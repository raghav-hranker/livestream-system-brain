# Vidyagram focus groups: app team guide

> The backend for your request `doc/focus_groups_backend_spec.md` (14 December 2026; our copy:
> [`focus-groups-backend-spec-app-team.md`](./focus-groups-backend-spec-app-team.md), called "your spec" below).
> Our plan: [`../plans/spec-vidyagram-focus-groups.md`](../plans/spec-vidyagram-focus-groups.md).
>
> **Status:** built on the backend branch `feat/vg-focus-groups` (at 779b4cb, 17 December). **Not live yet.** It ships
> in a normal Vidyagram release with no feature flag; the endpoints sit unused until the app calls them. We will tell
> you the release date.
> Base URL: `https://backend.vidyagramar.com/api`, so every path below starts `/api/focus/...`.
>
> Your spec is the contract: its paths, response objects and error codes are what we built. This guide lists only
> what differs, what your spec left open, and what we added. Where this guide says nothing, your spec holds.
>
> The JSON samples here are written from the code on that branch, not captured from a running server. The smoke
> script (`reference/scripts/vidyagram-focus-groups-smoke.cjs`) will be run on the test environment before release.

## Words used here

- **Group admin**: the student who owns a group (`role: "admin"` in the API). Your spec says "admin".
- **Moderator**: Vidyagram staff in the admin panel. A moderator is never a member of a group.

---

## 1. The four changes from your spec

1. **The public list without a search term is sorted by member count**, not live count: `memberCount` desc, then
   newest group first. The cursor is stable (it encodes `memberCount` and id), so a group does not jump between
   pages. `liveCount` is still sent on every row, worked out for the page you get. With `q`, the order is as your spec
   says: names that start with the term first, then `memberCount` desc. "My groups" is sorted by `liveCount` as your
   spec says.
   *Why:* live count changes every second and has to be worked out per group, so it can't be sorted on across every
   public group. If your list screen needs "most live first", sort the page you got on the phone.
2. **Account deletion leaves focus groups alone.** Deleting an account only disables it today (logging in again brings
   it back), so we don't remove the student from groups or hand their groups over. Instead a disabled student is left
   out on every read: not in `members`, not in `liveCount`, not in invite previews. They still count in `memberCount`,
   so `memberCount` can be larger than `members.length`. Don't show "23 members" by counting `members`; use
   `memberCount`. A group whose group admin disabled their account keeps that group admin (`admin.name` still shows)
   until a real account purge exists; moderators can hide or delete it.
3. **Blocked words are refused.** A name or description holding a word from the server's list is refused with
   `400 INVALID_NAME` or `400 INVALID_DESCRIPTION` on create, on edit, and on a moderator rename. `msg` says
   `The name has a word that is not allowed` / `The description has a word that is not allowed`. Show `msg`.
4. **Every path is under `/api`**: `PUT /api/focus/me/presence`, `GET /api/focus/groups/mine`, and so on. Your spec's
   base URL already ends in `/api`, so if you join base URL and path you need do nothing.

## 2. Answers to your open questions (spec § 11)

1. **Limits: accepted as you wrote them.** 100 members per group, 10 groups per student (group admin included),
   group admin of at most 3. They are one server constant; we will tell you before any change.
2. **Hiding one's live status: not in v1.** No `shareStatus` flag. Every member sees every member's status.
3. **Profanity: both.** The server refuses names and descriptions with blocked words (change 3), and moderators can
   hide, rename or delete any group (§ 8). The word list is about 60 terms, English and Hinglish, Latin and
   Devanagari; it matches whole words, ignores case and accents, and catches `f u c k`, `f.u.c.k` and letters
   repeated three or more times. It is short on purpose, so ordinary words are not refused; moderators catch the rest.

---

## 3. Auth and response shape

Every focus call needs the student's token: `Authorization: Bearer <token from login>`.

| Status | `msg` | `code` | When |
|---|---|---|---|
| 401 | `Access token required` | none | no header |
| 401 | `Invalid token` / `Token expired. …` / `Session has been terminated. …` | none | as on every student route: refresh or log in |
| 403 | `Student login required` | none | an admin token, or a half-way login token |

Success: `{ "state": <status>, "msg": "ok", "data": … }`. A few writes answer a different `msg` (below); switch on
`state` and `code`, never on `msg`.

Refusal: `{ "state": <status>, "msg": "<text to show>", "code": "<CODE>", "data": null }`. `ALREADY_MEMBER` is the one
refusal with a body (§ 6). A 500 has no `code`.

### Error codes

Your spec's § 7 table, plus one new code:

| Code | Status | |
|---|---|---|
| `INVALID_NAME`, `INVALID_DESCRIPTION`, `INVALID_VISIBILITY`, `INVALID_PRESENCE`, `CANNOT_REMOVE_SELF` | 400 | as your spec |
| **`INVALID_QUERY`** | 400 | **new**: a bad `q` or `cursor` on the public list, or a bad `cursor` on the ban list (§ 5, § 7) |
| `NOT_ADMIN`, `INVITE_REQUIRED`, `BANNED` | 403 | |
| `GROUP_NOT_FOUND`, `INVALID_CODE`, `NOT_MEMBER`, `NOT_BANNED` | 404 | |
| `ALREADY_MEMBER`, `GROUP_FULL`, `MEMBERSHIP_LIMIT_REACHED`, `ADMIN_LIMIT_REACHED`, `ADMIN_MUST_TRANSFER` | 409 | |
| `TOO_MANY_ATTEMPTS` | 429 | |

---

## 4. The student's own focus (spec § 3)

### 4.1 `PUT /api/focus/me/presence`

As your spec § 3.1. Checks, each a `400 INVALID_PRESENCE` with a `msg` naming the field:

- `status` one of `focusing`, `break`, `idle`; `clientTime` an ISO date. **Idle needs nothing else**; any other field
  sent with idle is ignored.
- Not idle: `startedAt` (not more than 5 min ahead, not more than 24 h ago); `plannedSeconds` **must be sent**, `null`
  or a whole number 60–86 400; `bankedSeconds` a whole number ≥ 0 and ≤ `plannedSeconds` when that is set.
- `source` may be left out or `null`; when sent it is `manual` or `scheduled`. `sessionId` is required when `source`
  is `manual`. `strict` may be left out (read as `false`).
- `focusing`: `segmentStartedAt` required; `endsAt` is `null` exactly when `plannedSeconds` is `null`.
- `break`: `breakEndsAt` required and at most 2 h from now; `resumeEndsAt` is `null` exactly when `plannedSeconds` is
  `null`. `segmentStartedAt` and `endsAt` are ignored on a break.
- A `clientTime` older than the stored one changes nothing and still answers `200` (with what is stored). A
  `clientTime` more than 5 min ahead is read as server time.

Response `200`:

```json
{ "state": 200, "msg": "ok",
  "data": { "status": "focusing", "focusedSecondsNow": 0, "endsAt": "2026-12-14T05:20:00.000Z", "breakEndsAt": null } }
```

`status` here is what the server works out now (your spec § 5), which is what other members see.

### 4.2 `POST /api/focus/me/presence/heartbeat`

As your spec. No body. Idle, or never reported: changes nothing and answers the same shape with `status: "idle"`.

### 4.3 `POST /api/focus/me/sessions`

As your spec § 3.3, with these details:

- **A malformed body is refused whole with `400 INVALID_PRESENCE`**: `sessions` missing or not a list, or more than
  100 sessions. Your spec had no code for this; nothing in such a call is stored. Retry it as smaller batches.
- Each session needs `id` (non-empty string, opaque: `scheduled_<ms>` is fine), `startedAt`, `endedAt` and
  `focusedSeconds` (whole number ≥ 0). `plannedSeconds` (whole number, or `null`/left out for "no end time"),
  `completed`, `strict` and `source` may be left out, but must have the right type when sent.
- The same `id` twice in one call is stored once and listed once in `accepted`.
- `rejected[].reason` codes, checked in this order:

| `reason` | When |
|---|---|
| `BAD_FIELD` | not an object; a required field missing; a field of the wrong type. `id` is `null` here when the session had no string `id` |
| `ENDED_BEFORE_START` | `endedAt` ≤ `startedAt` |
| `STARTS_IN_FUTURE` | `startedAt` more than 5 min ahead of server time |
| `OVER_24H` | `focusedSeconds` > 86 400 |
| `FOCUSED_TOO_LONG` | `focusedSeconds` > (`endedAt` − `startedAt`) + 60 s |

- As your spec: an accepted session whose `id` is the presence's `sessionId` sets presence idle. A **scheduled
  window** (presence sent with no `sessionId`) goes idle when an accepted session has the same `startedAt`, so keep
  `startedAt` identical between the window's presence report and its upload.
- A day is the IST day of `startedAt`, as your spec says.

## 5. Groups (spec § 4)

Every endpoint is as your spec gives it. Additions and differences:

### `POST /api/focus/groups` (create)

`201` with Group detail. Name 3–40 characters after trimming and collapsing spaces (counted as a student sees them,
so Devanagari is not over-counted); description up to 160 after trimming, `null` or left out means `""`.

### `GET /api/focus/groups/mine`

As your spec.

### `GET /api/focus/groups/public?q&cursor&limit`

- Sort: change 1 in § 1.
- `q` must be 2–40 characters after trimming, else **`400 INVALID_QUERY`**. An empty `q=` is no search.
- A `cursor` the list didn't give out answers **`400 INVALID_QUERY`**. A cursor from a list without `q` is not valid
  for a search and the other way round: drop the cursor when the search term changes.
- `limit` outside 1–50 is clamped to it, not refused; a non-number means 20.
- Hidden groups (a moderator hid them) and groups that removed the caller are not listed.

### `GET /api/focus/groups/:groupId`

As your spec: `BANNED` first, then `GROUP_NOT_FOUND` for deleted, and for private when not a member. A non-member of
a public group gets the detail with `inviteCode: null`, `bannedCount: null`, `members: []`. A malformed id is
`404 GROUP_NOT_FOUND`.

### `POST /api/focus/groups/:groupId/join`

As your spec, with one difference: **a member of a private group calling join by id gets `409 ALREADY_MEMBER`** (with
the Group detail), not `INVITE_REQUIRED`. Membership is checked before visibility. Order: `GROUP_NOT_FOUND`, `BANNED`,
`ALREADY_MEMBER`, `INVITE_REQUIRED`, `GROUP_FULL`, `MEMBERSHIP_LIMIT_REACHED`.

### `GET /api/focus/groups/invite/:code` and `POST /api/focus/groups/invite/:code/join`

- The code is trimmed and upper-cased, so `k7mq2x` works.
- **A code that isn't 6 characters of `ABCDEFGHJKMNPQRSTUVWXYZ23456789` answers `404 INVALID_CODE` and counts as a
  failed lookup.** Check the shape on the phone before calling, so typos don't use up the limit.
- 20 failed lookups per student per hour (preview and join together). After that **every** code answers
  `429 TOO_MANY_ATTEMPTS` until the hour from the first failure is up, a valid code included. A valid code never
  counts.
- The preview works for a student the group removed: `isBanned: true`. Show "You were removed from this group"
  instead of a Join button; join by code would answer `403 BANNED`.
- The preview and join by code work for private groups and for groups a moderator hid.

### `POST /api/focus/groups/:groupId/invite-code`

As your spec, `data: { "inviteCode": "K7MQ2X" }`. **A private group the caller isn't in answers
`404 GROUP_NOT_FOUND`, not `NOT_ADMIN`**, so a stranger can't learn the group exists. A member who isn't the group
admin, or anyone on a public group, gets `403 NOT_ADMIN`. The same rule holds for every group admin action below.

### `POST /api/focus/groups/:groupId/leave`

As your spec. `200`, `msg: "You left the group"`, `data: null`.

### Group admin actions

| Endpoint | Notes |
|---|---|
| `PATCH /api/focus/groups/:groupId` | Only the fields sent change; `{}` changes nothing and answers the detail |
| `DELETE /api/focus/groups/:groupId/members/:userId` | Remove = ban (one action; unban is the way back). `200`, `msg: "Removed from the group"`, `data: null`. Order: `CANNOT_REMOVE_SELF`, then `NOT_MEMBER` |
| `GET /api/focus/groups/:groupId/bans?cursor&limit` | As your spec. `limit` clamped to 1–50; **a bad `cursor` is `400 INVALID_QUERY`** |
| `DELETE /api/focus/groups/:groupId/bans/:userId` | `200`, `msg: "Unbanned"`, `data: null` |
| `POST /api/focus/groups/:groupId/transfer-admin` | **Answers the Group detail as the old group admin now sees it** (`role: "member"`, `bannedCount: null`); your spec gave no shape. Naming yourself changes nothing and answers the detail. Order: `NOT_MEMBER`, then `ADMIN_LIMIT_REACHED` |
| `DELETE /api/focus/groups/:groupId` | `200`, `msg: "Group deleted"`, `data: null`. The code stops at once; every member's next read is `404 GROUP_NOT_FOUND` |

## 6. Response objects (spec § 6)

As your spec. Details:

- `ALREADY_MEMBER` carries the Group detail in `data`, so you can open the group.
- `image` is the profile picture URL, or `null` (show initials). `name` is first and last name, or `Student` when the
  profile has neither.
- Member `session.startedAt` is the presence's `startedAt`; `session.endsAt` after a break that ran out is the
  `resumeEndsAt` you sent.
- `todaySeconds` and `totalSeconds` add the running session only when it **started today (IST)** and isn't uploaded
  yet. A session running across midnight adds nothing live to either until it is uploaded; then its seconds count to
  the day it started, as your spec says.
- Disabled students are not in `members` (change 2).

---

## 7. Moderators (spec § 8)

Moderators work in the Vidyagram admin panel, screen "Focus Groups". What the app sees:

- **Hide** takes a public group off the public list and search. **A hidden group still works**: members see it in
  "My groups" and open it as before, and its invite code previews and joins. Nothing tells the members. A moderator
  can unhide it.
- **Rename** changes the name (the same 3–40 and word rules). Members see the new name on their next read. The group
  admin can still edit it afterwards.
- **Delete** is the same as the group admin deleting it: gone for everyone (`404 GROUP_NOT_FOUND`), code dead, no
  restore in v1.

None of this is announced to the group. There are no notifications in v1.

## 8. Known v1 limits

- **Open-ended sessions** ("until I turn it off") show as focusing for 3 h after the app's last report or heartbeat.
  A student who focuses longer without opening Vidyagram shows idle until they next open it. Report on every launch
  and resume and send the heartbeat every 5 min while the app is in front.
- **Scheduled windows** (and anything the native blocker starts) that start while the app is closed are invisible
  to the group until the app next opens and reports.
- Timed sessions end on time with no call: they show idle 2 min after `endsAt`.
- No realtime: poll the group page every 30 s while it is open and in front, as your spec plans.
- No notification to a removed or unbanned student.

## 9. Not confirmed yet

- No sample here is captured from a running server; they follow the code at 779b4cb. They will be checked when the
  smoke script runs on the test environment, before release.
- The word list is a draft until the Vidyagram team reviews it before release; the words may change, the rule won't.
