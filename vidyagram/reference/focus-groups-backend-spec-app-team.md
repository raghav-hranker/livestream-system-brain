# Focus Groups — Backend Specification

> **Base URL:** `https://backend.vidyagramar.com/api`
> **Client status:** not started. The app side is in `doc/focus_groups_app_guide.md`
> **Backend status:** not started
> **Written:** 14 December 2026

Focus mode (`doc/focus_mode.md`) lets a student block other apps while they study. Today it has no
backend: every session lives on the phone. **Focus groups** add a social layer. Students join groups,
and each member sees who in the group is focusing right now and how much they have focused.

- A group has exactly **one admin**, the student who created it.
- The admin makes the group **public** or **private**.
  - **Public:** listed in the public group list and found by search. Anyone can join.
  - **Private:** not listed and not searchable. Joining needs the group's **invite code**.
- The admin can **kick** a member out of the group. A kicked member can't rejoin (section 4.11) until the
  admin **unbans** them.
- The admin has a **ban list** for the group. Nobody else can see it (sections 4.14 and 4.15).
- Every group shows how many of its members are **live now** (focusing at this moment).
- For each member, the group shows:
  - name
  - profile image
  - time focused (today and all time)
  - whether they have focused today
  - whether they are focusing now

To show this, the server needs two things it doesn't have today:

1. **Live presence.** The app reports when a session starts, goes on a break, comes back and ends.
2. **Finished sessions.** The app uploads each session when it ends, so the server can total focused time.

All responses use the usual envelope `{ "state": <HTTP status>, "msg": "<text>", "data": … }`. Error
responses also carry a machine-readable `code` (section 7). Times are ISO-8601 UTC. A "day" is a
calendar day in IST (`Asia/Kolkata`).

---

## 1. What we need from the backend

| # | Kind | What |
|---|---|---|
| 1 | Collections | `focus_groups`, `focus_group_members`, `focus_presence`, `focus_sessions`, `focus_daily` (section 2) |
| 2 | Endpoints: me | `PUT /focus/me/presence`, `POST /focus/me/presence/heartbeat`, `POST /focus/me/sessions` (section 3) |
| 3 | Endpoints: groups | Create, list, search, view, edit, join, invite code, leave, kick, ban list, unban, transfer, delete (section 4) |
| 4 | Jobs | Presence expiry and the break-to-focus flip, computed on read (section 5) |
| 5 | Admin panel | List, hide and delete groups (section 8) |
| 6 | Account deletion | Clean-up of memberships and admin hand-over (section 9) |

Every endpoint needs the normal user token (`Authorization: Bearer <token>`). Name and image always
come from the user's profile on the server. The app never sends them.

---

## 2. Data model

Suggested Mongo shape. Field names in the API are what matter; the storage is up to you.

### `focus_groups`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Group id |
| `name` | string | 3–40 chars, trimmed, inner whitespace collapsed |
| `description` | string | 0–160 chars, optional |
| `visibility` | `"public"` \| `"private"` | |
| `inviteCode` | string | 6 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L). Unique among groups that are not deleted. Matched case-insensitively |
| `adminId` | ObjectId | The single admin; always also a member |
| `memberCount` | int | Kept in step with `focus_group_members`, used for listing and sorting |
| `bans` | `[{ userId, bannedAt }]` | Members the admin kicked; they can't rejoin while listed (sections 4.11, 4.14, 4.15). One entry per user |
| `hidden` | bool | Set from the admin panel: left out of public list and search (section 8) |
| `createdAt`, `updatedAt` | Date | |
| `deletedAt` | Date \| null | Soft delete |

Indexes: `inviteCode` (unique, partial on `deletedAt: null`); `{visibility, hidden, deletedAt}`; a text
or collation index on `name` for search.

### `focus_group_members`

| Field | Type | Notes |
|---|---|---|
| `groupId` | ObjectId | |
| `userId` | ObjectId | |
| `role` | `"admin"` \| `"member"` | |
| `joinedAt` | Date | |

Unique index `{groupId, userId}`; index `{userId}`.

### `focus_presence` (one document per user)

| Field | Type | Notes |
|---|---|---|
| `userId` | ObjectId | Unique |
| `status` | `"focusing"` \| `"break"` \| `"idle"` | As last reported |
| `sessionId` | string \| null | The app's session id (UUID); `null` for a scheduled window |
| `source` | `"manual"` \| `"scheduled"` | |
| `strict` | bool | |
| `startedAt` | Date | When the session started |
| `plannedSeconds` | int \| null | The goal; `null` for "until I turn it off" |
| `bankedSeconds` | int | Focused seconds from segments that already ended (before the last break) |
| `segmentStartedAt` | Date \| null | Start of the running focus segment; `null` on a break |
| `endsAt` | Date \| null | When a timed session ends if it keeps running |
| `breakEndsAt` | Date \| null | When the break ends; focus restarts by itself then |
| `resumeEndsAt` | Date \| null | The session's new `endsAt` once the break ends by itself |
| `lastReportAt` | Date | Server time of the last `PUT` or heartbeat |
| `clientTime` | Date | The device time the report was made, for ordering (section 3.1) |

### `focus_sessions`

| Field | Type | Notes |
|---|---|---|
| `userId` | ObjectId | |
| `sessionId` | string | The app's id. Unique with `userId`, which makes uploads idempotent |
| `startedAt`, `endedAt` | Date | |
| `focusedSeconds` | int | Breaks excluded |
| `plannedSeconds` | int | `0` for a session with no end time |
| `completed` | bool | |
| `strict` | bool | |
| `source` | `"manual"` \| `"scheduled"` | |
| `day` | string | `yyyy-MM-dd` in IST, from `startedAt`. This matches the app: a session counts towards the day it started |

### `focus_daily` (aggregate, maintained on upload)

`{userId, day, seconds}`, unique on `{userId, day}`, `$inc`'d when a new session is stored. Also keep
`focusTotalSeconds` on the user (or on this collection's summary row), so a member's totals are one
read rather than a sum over all sessions.

---

## 3. Endpoints: the current user's focus

These calls are writes. The app makes them from Focus mode whether or not the user is in any group, so
stats are already in place when they join one.

### 3.1 `PUT /focus/me/presence`

Reports the user's live state. The app calls it on:
- session start
- break start
- break end, whether early or on time
- session end
- every app launch or resume while a session or scheduled window runs

Last write wins, ordered by `clientTime`.

```http
PUT /api/focus/me/presence
Authorization: Bearer <token>
Content-Type: application/json
```

```json
{
  "status": "focusing",
  "sessionId": "1b6f0a52-6a43-4c8e-9a2e-0f3c4f1c9d11",
  "source": "manual",
  "strict": true,
  "startedAt": "2026-12-14T04:30:00.000Z",
  "plannedSeconds": 3000,
  "bankedSeconds": 0,
  "segmentStartedAt": "2026-12-14T04:30:00.000Z",
  "endsAt": "2026-12-14T05:20:00.000Z",
  "breakEndsAt": null,
  "resumeEndsAt": null,
  "clientTime": "2026-12-14T04:30:00.412Z"
}
```

On a break: `status: "break"`, `segmentStartedAt: null`, `endsAt: null`, `breakEndsAt` and
`resumeEndsAt` set, and `bankedSeconds` holds the focus so far.

Going idle (session ended, emergency exit, logout): `{ "status": "idle", "clientTime": "…" }`. Every
other field may be left out.

| Field | Required | Rule |
|---|---|---|
| `status` | yes | One of the three values |
| `clientTime` | yes | A report with a `clientTime` older than the stored one is ignored: answer `200`, store nothing. A `clientTime` more than 5 min ahead of server time is clamped to server time |
| `sessionId` | when `source` is `manual` | |
| `startedAt` | when not idle | Not in the future (5 min tolerance); not more than 24 h ago |
| `plannedSeconds` | when not idle | `null` or 60–86 400 |
| `bankedSeconds` | when not idle | 0 ≤ value ≤ `plannedSeconds` (when set) |
| `segmentStartedAt` / `endsAt` | `focusing` only | `endsAt` is `null` exactly when `plannedSeconds` is `null` |
| `breakEndsAt` / `resumeEndsAt` | `break` only | `breakEndsAt` ≤ 2 h after now |

Response `200`: the stored presence as section 6.3 shows it (`status`, `focusedSecondsNow`, `endsAt`,
`breakEndsAt`).

### 3.2 `POST /focus/me/presence/heartbeat`

No body. Sets `lastReportAt = now` on the current presence. A no-op while idle. Only needed for sessions
with no end time (section 5). Response `200` with the same body as 3.1.

### 3.3 `POST /focus/me/sessions`

Uploads finished sessions. It is idempotent on `(userId, sessionId)`, so the app retries freely and
re-uploads its full history the first time (backfill).

```json
{
  "sessions": [
    {
      "id": "1b6f0a52-6a43-4c8e-9a2e-0f3c4f1c9d11",
      "startedAt": "2026-12-14T04:30:00.000Z",
      "endedAt": "2026-12-14T05:24:10.000Z",
      "focusedSeconds": 3000,
      "plannedSeconds": 3000,
      "completed": true,
      "strict": true,
      "source": "manual"
    }
  ]
}
```

- At most 100 sessions per call.
- Scheduled sessions come from the native blocker. Their `id` is the native record's key, or
  `scheduled_<startMs>` when it has none. Treat it as an opaque string like any other id.
- Validation, per session:
  - `endedAt` > `startedAt`
  - `startedAt` not in the future (5 min tolerance)
  - 0 ≤ `focusedSeconds` ≤ `endedAt − startedAt` + 60
  - `focusedSeconds` ≤ 86 400
- A failed session is rejected on its own; the rest of the batch is still stored.
- When a stored session's `id` equals the presence's `sessionId`, set the presence to `idle`. This
  handles an app that uploaded the session but whose idle `PUT` was lost.
- A session already stored is answered as `accepted` and changes nothing. Never `$inc` the daily
  aggregate twice.

Response `200`:

```json
{
  "state": 200,
  "msg": "ok",
  "data": {
    "accepted": ["1b6f0a52-6a43-4c8e-9a2e-0f3c4f1c9d11"],
    "rejected": [{ "id": "…", "reason": "FOCUSED_TOO_LONG" }]
  }
}
```

The app marks both `accepted` and `rejected` ids as done and doesn't send them again. Only a non-200
response, or a lost one, makes it retry.

What the app **does not** upload, on purpose: which apps were blocked, blocked-open counts, break
details, emergency-exit reasons. Nothing per app leaves the phone.

---

## 4. Endpoints: groups

`:groupId` is the ObjectId. Every endpoint returns `404 GROUP_NOT_FOUND` for a deleted group, and for a
group hidden from the user under the visibility rules (section 6.4).

Limits. These are server constants; tell us if you change them, because the app shows them.

| Limit | Value |
|---|---|
| Members per group | 100 |
| Groups a user is a member of (admin included) | 10 |
| Groups a user is admin of | 3 |

### 4.1 `POST /focus/groups`: create

```json
{ "name": "SSC CGL 2027 night owls", "description": "10 PM – 1 AM, daily", "visibility": "private" }
```

The caller becomes the admin and first member. A fresh `inviteCode` is generated for public groups too,
so a public group can also be shared by code. Response `201`, with `data` as **Group detail**
(section 6.2).

Errors:
- `400 INVALID_NAME`, `INVALID_DESCRIPTION` or `INVALID_VISIBILITY`
- `409 ADMIN_LIMIT_REACHED`
- `409 MEMBERSHIP_LIMIT_REACHED`

### 4.2 `GET /focus/groups/mine`: the user's groups

All groups the user is a member of (at most 10), with no paging. Sorted by `liveCount` desc, then
`joinedAt` desc. `data: { "groups": [Group summary…] }`.

### 4.3 `GET /focus/groups/public`: public list and search

| Query | Notes |
|---|---|
| `q` | Optional. 2–40 chars after trimming. Case- and accent-insensitive substring match on `name`. Escape it if you build a regex |
| `cursor` | Opaque, from the last page's `nextCursor` |
| `limit` | 1–50, default 20 |

- Lists only `visibility: "public"`, `hidden: false` and not deleted.
- Groups the user is already in are included, with `isMember: true`.
- Groups the user was kicked from are left out.
- Without `q`, sorted by `liveCount` desc, then `memberCount` desc, then `_id`.
- With `q`, sorted by match quality (prefix before substring), then `memberCount` desc.
- `liveCount` changes from second to second, so the cursor may encode `{memberCount, _id}` and accept that
  a group can move between pages. The app removes duplicates by id.

`data: { "groups": [Group summary…], "nextCursor": "…" | null }`.

### 4.4 `GET /focus/groups/:groupId`: detail

- For a member: **Group detail** (section 6.2), with `inviteCode` and the full `members` list.
- For a non-member of a public group: the same, without `inviteCode` and with `members: []`. They see
  name, description, counts and the admin's name before joining.
- For a non-member of a private group: `404 GROUP_NOT_FOUND`. Private groups are reached only through
  the invite endpoints.
- For a user who was kicked from the group, public or private: `403 BANNED`. This comes before the two
  rules above, so the app can say they were removed instead of saying the group is gone.

`members` holds all members (at most 100), each a **Member** (section 6.3). The app polls this every 30 s
while the group page is open and in front, so keep it to one query for membership and one batched read
each for presence, daily seconds and totals. No N+1 reads.

### 4.5 `PATCH /focus/groups/:groupId`: edit (admin)

Any of `name`, `description`, `visibility`, with the same rules as create. Switching to private takes
the group out of the public list at once; current members stay. Response: Group detail. Errors:
- `403 NOT_ADMIN`
- `400 INVALID_*`

### 4.6 `POST /focus/groups/:groupId/join`: join a public group

Response: Group detail as a member. Errors:
- `403 INVITE_REQUIRED` (the group is private)
- `403 BANNED`
- `409 GROUP_FULL`
- `409 MEMBERSHIP_LIMIT_REACHED`
- `409 ALREADY_MEMBER`. Also send the Group detail in `data`, so the app can simply open it.

### 4.7 `GET /focus/groups/invite/:code`: preview by code

Lets the app show "Join *SSC CGL 2027 night owls*? 23 members · 4 live now" before joining. Works for
public and private groups. Response: **Invite preview** (section 6.4). Errors:
- `404 INVALID_CODE` (unknown, regenerated or deleted group)
- `429 TOO_MANY_ATTEMPTS`

Rate limit: 20 failed lookups per user per hour, so codes can't be guessed. Counted together with 4.8.

### 4.8 `POST /focus/groups/invite/:code/join`: join by code

Works for both visibilities. Same response and errors as 4.6, except it never returns `INVITE_REQUIRED`.

### 4.9 `POST /focus/groups/:groupId/invite-code`: new code (admin)

Generates a new code. The old one stops working at once; current members stay. Response:
`{ "inviteCode": "K7MQ2X" }`. Error: `403 NOT_ADMIN`.

Every member sees the current code in Group detail and can share it. Only the admin can change it.

### 4.10 `POST /focus/groups/:groupId/leave`

- A member leaves.
- The admin can't leave while other members remain: `409 ADMIN_MUST_TRANSFER`. They have to transfer
  first (4.12), or delete the group (4.13).
- An admin who is the only member leaves by deleting the group: answer as for a successful leave.

Response `200`, `data: null`. Error: `404 NOT_MEMBER`.

### 4.11 `DELETE /focus/groups/:groupId/members/:userId`: kick a member (admin)

Only the admin can call it. In one atomic step it:
- deletes the membership and lowers `memberCount`
- adds `{ userId, bannedAt }` to `bans`, so they can't rejoin from the public list or by code, even after
  the admin changes the code or hands the group over

From the next read the kicked member is gone from `members`, `liveCount` and the other members' lists.
The group leaves their "My groups" and frees one of their 10 memberships. Their own focus history and
presence are not touched. The ban lasts until the admin lifts it (4.15). There is no notification in v1.

Response `200`, `data: null`. Errors:
- `403 NOT_ADMIN`
- `400 CANNOT_REMOVE_SELF`
- `404 NOT_MEMBER`

### 4.12 `POST /focus/groups/:groupId/transfer-admin`: hand over (admin)

Body `{ "userId": "…" }`. The target must be a member. Roles swap atomically. Errors:
- `403 NOT_ADMIN`
- `404 NOT_MEMBER`
- `409 ADMIN_LIMIT_REACHED` (the target is already admin of 3)

### 4.13 `DELETE /focus/groups/:groupId`: delete (admin)

Soft-deletes the group and drops all memberships. Its invite code stops working. Error: `403 NOT_ADMIN`.

### 4.14 `GET /focus/groups/:groupId/bans`: ban list (admin)

The users kicked from this group. **Only the current admin can read it.** After a hand-over (4.12) the new
admin sees the whole list and the old one no longer does.

| Query | Notes |
|---|---|
| `cursor` | Opaque, from the last page's `nextCursor` |
| `limit` | 1–50, default 20 |

Newest ban first. The list has no size limit, so page it.

```json
{
  "state": 200,
  "msg": "ok",
  "data": {
    "bans": [
      {
        "userId": "6a9000000000000000000a22",
        "name": "Rahul Singh",
        "image": null,
        "bannedAt": "2026-12-14T06:10:00.000Z"
      }
    ],
    "nextCursor": null
  }
}
```

`name` and `image` come from the user profile, as for members. No focus data is returned: the admin
doesn't see a banned user's activity. Error: `403 NOT_ADMIN` for everyone else, members included.

### 4.15 `DELETE /focus/groups/:groupId/bans/:userId`: unban (admin)

Removes the user from `bans`. It does **not** add them back to the group. They can join again the usual
way: from the public list, or with the invite code. The normal join limits apply (`GROUP_FULL`,
`MEMBERSHIP_LIMIT_REACHED`). There is no notification in v1.

Response `200`, `data: null`. Errors:
- `403 NOT_ADMIN`
- `404 NOT_BANNED`

---

## 5. Presence: how "focusing now" is worked out

The app can't be relied on to report the end of everything. A session runs while the student is in
other apps, Android may kill the app, and a scheduled window starts with the app closed. So the server
**derives** each member's status at read time from the stored presence and the clock. It doesn't trust
the stored `status` alone. Computed on read, no cron:

```
now = server time
p   = stored presence

if p.status == "break":
    if now < p.breakEndsAt:            → "break"
    else (the break ended by itself; the phone resumed blocking natively):
        treat as focusing with segmentStartedAt = p.breakEndsAt, endsAt = p.resumeEndsAt
        and fall through to the focusing rule below

if p.status == "focusing":
    if p.endsAt != null:               → "focusing" while now < p.endsAt + 120 s grace, else "idle"
    else (no end time):                → "focusing" while now < p.lastReportAt + 3 h, else "idle"

otherwise                              → "idle"
```

- **Timed sessions** end on time without any call: the server stops showing them at `endsAt`. An
  emergency exit or End sends `idle` straight away.
- **Sessions with no end time** (“until I turn it off”) stay live for 3 h after the app's last report.
  The app reports on every launch and resume and sends a heartbeat every 5 min while it is in front. A
  student who focuses for over 3 h without opening Vidyagram drops to idle until they next open it.
  This limit is known and accepted for v1.
- **Scheduled windows** that start while the app is closed are invisible until the app next opens
  (this also applies to sessions the native side starts). Accepted for v1. Reporting from the native
  blocker is a later step on the app side and needs nothing new on the server.

`focusedSecondsNow`, the focus so far in the running session:
- `focusing`: `bankedSeconds + (now − segmentStartedAt)`
- `break`: `bankedSeconds`
- In both cases, clamp it to `plannedSeconds` when set.

After a break that ended by itself, use the flipped values: `segmentStartedAt = breakEndsAt`.

---

## 6. Response objects

### 6.1 Group summary (lists)

```json
{
  "id": "6a9000000000000000000501",
  "name": "SSC CGL 2027 night owls",
  "description": "10 PM – 1 AM, daily",
  "visibility": "private",
  "memberCount": 23,
  "liveCount": 4,
  "maxMembers": 100,
  "isMember": true,
  "role": "admin",
  "admin": { "id": "…", "name": "Riya Sharma" }
}
```

- `liveCount`: members whose derived status (section 5) is `focusing`. Members on a break are not counted.
- `role`: `"admin"`, `"member"`, or `null` for a non-member.

### 6.2 Group detail

The summary, plus:

```json
{
  "inviteCode": "K7MQ2X",
  "bannedCount": 2,
  "createdAt": "2026-12-14T04:00:00.000Z",
  "members": [Member…]
}
```

- `inviteCode` is `null` for non-members.
- `bannedCount` is the size of the ban list, sent to the admin only. It is `null` for everyone else, so
  members can't tell that anyone was kicked.
- Members are sorted by:
  1. status: `focusing`, then `break`, then `idle`
  2. `todaySeconds` desc
  3. name

### 6.3 Member

```json
{
  "userId": "6a9000000000000000000a11",
  "name": "Aman Verma",
  "image": "https://…/profile/aman.jpg",
  "role": "member",
  "isMe": false,
  "status": "focusing",
  "session": {
    "startedAt": "2026-12-14T04:30:00.000Z",
    "focusedSecondsNow": 1260,
    "plannedSeconds": 3000,
    "endsAt": "2026-12-14T05:20:00.000Z",
    "breakEndsAt": null,
    "strict": true
  },
  "focusedToday": true,
  "todaySeconds": 4860,
  "totalSeconds": 312400,
  "lastFocusedAt": "2026-12-14T04:30:00.000Z"
}
```

| Field | Rule |
|---|---|
| `name`, `image` | From the user profile, the same fields the leaderboards use. `image` is `null` when the user has none; the app shows initials |
| `status` | Derived (section 5) |
| `session` | `null` when idle |
| `todaySeconds` | Today's (IST) `focus_daily.seconds`, **plus** `focusedSecondsNow` of a live session whose `sessionId` isn't stored in `focus_sessions` yet and which started today. Without that rule the running session is counted twice once it is uploaded, or missed until it is |
| `totalSeconds` | All-time stored seconds, plus the same live addition |
| `focusedToday` | `todaySeconds ≥ 60` |
| `lastFocusedAt` | `startedAt` of the latest stored or live session; `null` if never |

### 6.4 Invite preview

The Group summary fields, plus `"isBanned": false` and `"isFull": false`. It never includes members or
the invite code.

---

## 7. Errors

The body is `{ "state": <status>, "msg": "<human text>", "code": "<CODE>", "data": null }`. The app
switches on `code` and shows `msg` when it doesn't know the code.

| Code | Status |
|---|---|
| `INVALID_NAME`, `INVALID_DESCRIPTION`, `INVALID_VISIBILITY`, `INVALID_PRESENCE`, `CANNOT_REMOVE_SELF` | 400 |
| `NOT_ADMIN`, `INVITE_REQUIRED`, `BANNED` | 403 |
| `GROUP_NOT_FOUND`, `INVALID_CODE`, `NOT_MEMBER`, `NOT_BANNED` | 404 |
| `ALREADY_MEMBER`, `GROUP_FULL`, `MEMBERSHIP_LIMIT_REACHED`, `ADMIN_LIMIT_REACHED`, `ADMIN_MUST_TRANSFER` | 409 |
| `TOO_MANY_ATTEMPTS` | 429 |

---

## 8. Admin panel

Public groups carry student-written names that anyone can search, so they need moderation:

- List all groups: search by name or invite code, filter by visibility, hidden or deleted. Show member
  count, admin and created date.
- **Hide from public list** (`hidden: true`): stays usable by its members and by code.
- **Rename**, for an offensive name.
- **Delete.**

A word filter on `name` and `description` at create and edit time (`400 INVALID_NAME`) is welcome, but
not required for v1.

---

## 9. Account deletion and logout

- **Account deleted:**
  - Remove the user from every group and every ban list, and delete their presence.
  - Their `focus_sessions` and `focus_daily` follow the normal account-deletion policy.
  - Where they were admin, make the longest-standing member admin. If they were the only member, delete
    the group.
- **Logout:** nothing to do on the server. The app sends `idle` before it clears the token.

---

## 10. Out of scope for v1

These may come later:
- Realtime updates over a socket. The app polls.
- Group chat
- Leaderboards and weekly ranks
- Group images
- More than one admin
- Join requests and approval
- Notifications such as "3 friends are focusing"

## 11. Open questions for the backend

1. Is 100 members per group, 10 groups per user and 3 admin roles per user right for server load?
2. Should a user be able to hide their live status from groups while staying a member? This needs a
   `shareStatus` flag on presence. Not in v1 unless product asks.
3. Who owns profanity checks on group names: the server, or admin moderation only?
