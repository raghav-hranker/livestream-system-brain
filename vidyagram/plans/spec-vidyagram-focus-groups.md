# Spec: Focus groups (Vidyagram)

Status: `ready-for-agent`
Tenant: **vidyagram** (781). Nothing here touches quicktricks.
Source: the app team's request, [`../reference/focus-groups-backend-spec-app-team.md`](../reference/focus-groups-backend-spec-app-team.md)
(their `doc/focus_groups_backend_spec.md`, 2026-12-14, called "the app spec" below). Grilled with the user 2026-12-17.
Domain: backend `CONTEXT.md` § Focus groups; [ADR 0026](../../../worktrees/vg-focus-groups-backend/docs/adr/0026-focus-presence-derived-on-read.md)
(backend `docs/adr/0026-focus-presence-derived-on-read.md`).
Tasks: [`tasks/focus-groups/README.md`](tasks/focus-groups/README.md).
Code facts were read on 2026-12-17 at backend `origin/vidyagram-admin` `3891c74f6`, admin `origin/vidyagram-admin` `5fcede61`.

| Repo | Branch | Owns |
|---|---|---|
| backend (`quicktricks-backend`) | `feat/vg-focus-groups` off `vidyagram-admin`, worktree `~/Projects/worktrees/vg-focus-groups-backend` | every endpoint, presence, totals, limits, word list |
| admin (`quicktricks-admin`) | `feat/vg-focus-groups` off `vidyagram-admin`, fresh worktree (not cut yet) | the Focus Groups moderator screen |
| app (`hranker-com/vidyagram`) | the app team's | everything the student sees. Not built here |

## Problem Statement

Focus mode blocks other apps while a student studies, but it lives only on the phone. The server never hears of a
session, so students can't study "together": nobody can see who else is focusing or how much they've focused. The
app team wants groups where members see each other's live focus and focused time, and has written the API it
will build against.

## Solution

Build the app spec's backend on the VG backend, under `/api/focus`, keeping its paths, response objects and error
codes. The app reports each student's live state and uploads finished sessions. The server keeps the history,
works out who is live from the last report and the clock, and serves groups that students create, join by list or
by invite code, and run as group admin. Vidyagram staff get one moderator screen in the VG admin panel to hide,
rename and delete groups, because public group names are student-written and searchable.

Four changes from the app spec, sent to the app team in [`../reference/focus-groups-api-guide.md`](../reference/focus-groups-api-guide.md):
1. The public list without a search term sorts by member count, not live count (ADR 0026).
2. Account deletion leaves focus groups alone; disabled students are left out on read (ADR 0026).
3. Names and descriptions with blocked words are refused with `400 INVALID_NAME` / `INVALID_DESCRIPTION`.
4. All paths sit under `/api` (`/api/focus/...`), as the app spec's base URL already implies.

## Decisions (user, 2026-12-17)

1. The app spec's paths, response objects and error codes are the contract. Only the four changes above differ.
2. Terms: **group admin** = the student who owns a group (`role: "admin"` in the API); **moderator** = VG staff
   in the admin panel. Never "admin" alone in code names, copy or docs.
3. Removing a member always bans them. One action; unban is the way back.
4. Limits 100 members per group, 10 groups per student, admin of 3, as one config object.
5. Public list sorted by `memberCount` desc, `_id`; `liveCount` computed only for the returned page. "My groups"
   sorted by `liveCount` as the app spec says.
6. No hiding of one's live status in v1.
7. A server word list (about 60 English and Hinglish terms, Latin and Devanagari) refuses names and descriptions,
   plus moderation. The user or VG team reviews the list before release.
8. Moderator screen: list, search, filter, hide, **unhide**, rename, delete, and a **read-only group view**.
9. Moderators delete softly, after a confirm that names the group and its member count. No restore in v1.
10. Ship in a normal VG release, no feature flag. The endpoints sit unused until the app ships.
11. Account deletion: remove nothing; leave disabled students (`status: 0`) out on read; set their presence idle.
12. Moderator history comes from the existing `auditlogs`; the group stores only `hiddenAt` and `moderatedName`.
13. Presence in Mongo, not Redis.
14. All-time totals in a `focus_totals` collection, not on `User`.
15. Invite-code limiter in Redis, fail-open, counting failures only.
16. Student routes refuse admin and half-way tokens; name and image as the leaderboards build them.

## User Stories

1. As a student, my focus sessions are recorded on the server whether or not I'm in a group, so my totals are
   there the day I join one.
2. As a student, I create a group, public or private, and become its group admin.
3. As a student, I browse and search public groups and join one in a tap.
4. As a student, I enter an invite code, see the group's name, members and live count, then join it.
5. As a member, I see who in my group is focusing now, who is on a break, and each member's time today and in total.
6. As a member, a classmate whose phone went quiet still shows as finished when their timer ran out.
7. As a member, I see the invite code and share it.
8. As a group admin, I edit the group, issue a new code, remove a member, see my ban list, unban, hand the group
   over, or delete it.
9. As a removed student, I can't rejoin by list or code until the group admin unbans me, and I'm told I was removed.
10. As a moderator, I find a group by name or code, open it, and hide, unhide, rename or delete it.
11. As a student, which apps I blocked never leaves my phone.

## Implementation Decisions

### Collections (backend, Mongoose)

Field names follow the app spec § 2; additions are marked.

- **`focus_groups`**: `name`, `description`, `visibility`, `inviteCode`, `adminId`, `memberCount`,
  `bans: [{userId, bannedAt}]`, `hidden`, `deletedAt`, timestamps. Added: `hiddenAt`, `moderatedName` (bool),
  `deletedBy: 'group-admin' | 'moderator'`. Indexes: `inviteCode` unique partial on `deletedAt: null`;
  `{visibility, hidden, deletedAt, memberCount, _id}` for the public list; `adminId`.
  Name search: case- and accent-insensitive substring via an escaped regex on a stored `nameKey` (name folded to
  lower case without accents), prefix matches ranked first. No text index: groups are few and names short.
- **`focus_group_members`**: `groupId`, `userId`, `role`, `joinedAt`. Unique `{groupId, userId}`; index `{userId}`.
- **`focus_presence`**: one per student, unique `userId`, fields per app spec § 2.
- **`focus_sessions`**: per app spec § 2, unique `{userId, sessionId}`.
- **`focus_daily`**: `{userId, day, seconds}` unique `{userId, day}`.
- **`focus_totals`** (added): `{userId, seconds, lastFocusedAt}` unique `userId`.

### Presence: what the server stores and shows

- `PUT /api/focus/me/presence` validates per app spec § 3.1 (`400 INVALID_PRESENCE`). It stores the report
  unless its `clientTime` is older than the stored one (answer 200, store nothing). A `clientTime` more than 5 min
  ahead is clamped to server time. `lastReportAt` = server time.
- `POST /api/focus/me/presence/heartbeat` sets `lastReportAt`; no-op while idle.
- Shown presence is worked out on each read, never stored, by one pure function
  `derivePresence(stored, now) → {status, session}` (ADR 0026):
  - **break** before `breakEndsAt` → break. At or after it → treat as focusing with `segmentStartedAt = breakEndsAt`,
    `endsAt = resumeEndsAt`, then the focusing rule.
  - **focusing** with `endsAt` → focusing while `now < endsAt + 120 s`, else idle.
  - **focusing** without `endsAt` → focusing while `now < lastReportAt + 3 h`, else idle.
  - anything else → idle.
  - `focusedSecondsNow` = `bankedSeconds` (+ `now − segmentStartedAt` when focusing), capped at `plannedSeconds`.
- A disabled student (`User.status: 0`) is always idle and is left out of member lists (decision 11).
- The 120 s grace, the 3 h window and the 2 h break cap are named constants beside the limits.

### Finished sessions and totals

- `POST /api/focus/me/sessions`, at most 100 per call. A malformed body or more than 100 sessions is refused whole
  with `400 INVALID_PRESENCE`, the app spec having no code of its own for it (the API guide says so). Each session is checked on its own per app spec § 3.3; a bad one goes to
  `rejected` with a reason code (`ENDED_BEFORE_START`, `STARTS_IN_FUTURE`, `FOCUSED_TOO_LONG`, `OVER_24H`,
  `BAD_FIELD`).
- Each new session is stored with an upsert that only inserts (`$setOnInsert`). Only when it was really inserted,
  the same transaction adds `focusedSeconds` to `focus_daily` (IST day of `startedAt`, via `istDay` in
  `services/vg/vgCommon.ts`) and to `focus_totals`, and moves `lastFocusedAt` forward. A repeat is `accepted` and
  adds nothing. Use `startPrimarySession()` (`utils/primarySession.ts`).
- If a stored session's id equals the presence's `sessionId`, set presence idle.

### Member numbers (app spec § 6.3)

- `todaySeconds` = `focus_daily` for today (IST) + `focusedSecondsNow` of a live or break session that started
  today and whose `sessionId` is not in `focus_sessions`. `totalSeconds` = `focus_totals.seconds` + the same live
  addition. `focusedToday` = `todaySeconds ≥ 60`. `lastFocusedAt` = latest of `focus_totals.lastFocusedAt` and a
  live session's `startedAt`.
- A group page is one membership read, then one `$in` read each for users, presence, today's daily rows, totals
  and the "is this live session already stored" check. No per-member reads. The app polls it every 30 s.
- Name: `` `${first_name} ${last_name}`.trim() || 'Student' ``; image: `profile_pic` when it is a non-empty
  string, else `null`. Same as `vgTestsController`.
- Members sorted focusing → break → idle, then `todaySeconds` desc, then name.

### Groups (app spec § 4)

Every endpoint as the app spec gives it, under `/api/focus/groups`. Notes:

- **Order of refusals** on detail, join and join-by-code: deleted or (for detail) private-and-not-member →
  `404 GROUP_NOT_FOUND`; banned → `403 BANNED` before both. Hidden groups behave normally for members and codes.
- **Create**: name 3–40 chars after trimming and collapsing spaces; description ≤ 160; both pass the word list.
  Invite code from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, retried on a unique-index clash. Limits checked in the
  creating transaction.
- **Limits** (`FOCUS_LIMITS = {membersPerGroup: 100, groupsPerStudent: 10, adminOfGroups: 3}`) are checked inside
  the join, create and transfer transactions so two racing joins can't pass 100.
- **Public list** (decision 5): `visibility: public, hidden: false, deletedAt: null`, not banned for the caller.
  Without `q`: `memberCount` desc, `_id` desc, cursor encodes both. With `q` (2–40 chars): prefix matches before
  substring, then `memberCount` desc; cursor is an offset. `liveCount` computed for the returned page only.
- **Remove a member** (`DELETE .../members/:userId`): in one transaction, delete the membership, decrement
  `memberCount`, `$addToSet`-style add to `bans` (one entry per user).
- **Ban list** (`GET .../bans`): group admin only, newest first, cursor paged, name and image only.
- **Transfer**: target must be a member and below the admin limit; roles swap in one transaction.
- **Leave**: a member leaves; the group admin gets `409 ADMIN_MUST_TRANSFER` while others remain; a group admin
  alone in the group leaves by deleting it (`deletedBy: 'group-admin'`).
- **Delete** (group admin): soft delete, drop memberships; the code stops because lookups require `deletedAt: null`.
- **Invite preview / join by code**: code matched upper-cased. Failed lookups (`INVALID_CODE`) count against
  `vg:focus:invite-fail:<userId>` (Redis INCR + 1 h EXPIRE, like `utils/forgotPasswordLimit.ts`): at 20,
  `429 TOO_MANY_ATTEMPTS`. Redis down or slow → allow. A valid code never counts.

### Responses and errors

- House envelope `{state, msg, data}`; errors add `code` (app spec § 7) with `data: null`, except
  `ALREADY_MEMBER`, which carries the Group detail. One `FocusRefusal` error class with a typed code → status map,
  thrown inside transactions to abort them (the `MoveRefusal` pattern in `adminCourseFolderMoveController.ts`).
- Group detail: `inviteCode` null for non-members; `bannedCount` for the group admin only, else null.

### Student routes

- New `routes/focusRoutes.ts`, mounted in `app.ts` as `/api/focus` after the student auth gate. `authenticateToken`
  on the router and `sessionStudentId(req)` in each handler, so admin and half-way tokens are refused. Add the
  routes to `STUDENT_ROUTES` in `middleware/studentAuthGate.ts`.
- Keep the logic in `services/vg/focus/` (presence, sessions, groups, numbers) with thin controllers, so the
  presence rule and the numbers are unit-testable without HTTP.

### Word list

- `services/vg/focus/blockedWords.ts`: about 60 terms, English and Hinglish, Latin and Devanagari. Match whole
  words after lower-casing, folding accents and collapsing letters repeated 3+ times. Applied on create and edit
  (student and moderator rename). The list is drafted by the implementer and marked for the user's review before
  release.

### Account deletion

- Nothing is removed (decision 11, ADR 0026). Reads drop students with `status: 0` from `members`, `liveCount`
  and previews. `memberCount` keeps counting them, so limits still hold if they return. No hook into
  `disableOwnAccount`.

### Moderator API (backend)

`routes/adminFocusGroupRoutes.ts`, mounted at `/api/admin/focus-groups`, `requireAdmin` +
`requireScreenPermission('focus-groups')`, like `bannedUserRoutes.ts`. Writes go through Mongoose so the
`auditlogs` hook records them.

| Method + path | Does |
|---|---|
| `GET /` | List. `q` (name or invite code), `visibility`, `hidden`, `deleted` filters, page + limit. Row: id, name, visibility, member count, group admin name, created, hidden, deleted, `moderatedName` |
| `GET /:id` | Read-only view: the row plus description and members (name, image, role, joined). No ban list, no focus numbers |
| `POST /:id/hide`, `POST /:id/unhide` | Sets `hidden` and `hiddenAt` / clears them |
| `PATCH /:id` `{name}` | Rename: same name rules and word list; sets `moderatedName: true` |
| `DELETE /:id` | Soft delete with `deletedBy: 'moderator'`, drops memberships |

### Moderator screen (admin)

- `app/admin/focus-groups/page.tsx` → `components/admin/FocusGroupsDashboard.tsx`, hooks in
  `hooks/api/use-focus-groups.ts`. Copy the Blocked Users screen (`BannedUsersDashboard.tsx`): `DataTable`,
  debounced search, filters, page size 20.
- Register `focus-groups` in all three lists: `components/Sidebar.tsx` `navigationItems`, `lib/permissions.ts`
  `ALL_SCREEN_KEYS`, `components/admin/AdminForm.tsx` `SCREEN_GROUPS`. Label "Focus Groups".
- Row actions: View, Hide / Unhide, Rename, Delete. Badges: Private, Hidden, Renamed by moderator, Deleted.
- Delete confirm names the group and its member count and says members lose the group and it can't be undone here.
- Follow `reference/coding-standards.md` for the dialogs and notices.
- After deploy, admins with a saved screen list need "Focus Groups" ticked by hand: note it in the release.

### API guide for the app team

`vidyagram/reference/focus-groups-api-guide.md`: base URL with `/api`, the four changes, the answers to the app
spec's open questions (limits accepted; no status hiding in v1; server word list + moderation), the
`rejected[].reason` codes, and that a moderator may hide, rename or delete a group.

## Testing Decisions

- Backend unit tests (no HTTP) on `derivePresence` with a fixed clock: every row of the worked example (start,
  break, break running out with no report, cap at planned, grace, 3 h window), plus the clamp and stale-`clientTime`
  rules. Unit tests on the word-list matcher and on name normalisation.
- Backend integration tests with an in-memory Mongo, per endpoint group:
  - sessions: re-upload adds nothing; IST day of a session across midnight; mixed accepted/rejected batch;
    upload sets matching presence idle.
  - numbers: `todaySeconds` before and after the running session is uploaded is the same (no double count).
  - groups: limits under two concurrent joins at 99 members; remove-then-rejoin refused by list and code, then
    allowed after unban; transfer and leave rules; private detail 404 vs banned 403; disabled student left out.
  - invite limiter with a fake Redis, and with Redis returning null (allowed).
  - moderator routes refuse a student token and an admin without the screen.
- Admin: hook tests in the house style; the screen checked in a browser against a local backend.
- `scripts/qt-tasks.sh tsc <worktree>` while editing, `verify <worktree> origin/vidyagram-admin` before any push
  (`reference/quicktricks-testing.md`). `/code-review` on the diff after `verify` is green.
- Before release: a two-student script on the VG test environment (create, join by code, presence, upload, remove,
  unban), added to `reference/scripts/` and listed in its README.

## Out of Scope

- The app side, realtime updates over sockets, group chat, leaderboards, group images, more than one group admin,
  join requests, notifications (app spec § 10).
- A student hiding their live status.
- The account purge job and the app spec's § 9 clean-up; they come with a real purge.
- Restoring a deleted group from the admin panel.
- Reporting from the phone's native blocker while the app is closed.

## Risks

- **Word list misses or overblocks.** Hinglish spelling varies; moderators are the backstop. Review the list
  before release.
- **Open-ended sessions show idle after 3 h** without the app opening, and scheduled windows started with the app
  closed are invisible. Accepted for v1; stated in the API guide.
- **A group whose group admin deleted their account has no admin** until a purge exists. Moderators can act.
- **The app team may object to the public sort change.** Raise it with them before the app builds the list.
