# Session upload and totals

Status: `done` (backend d3ed5aaba on `feat/vg-focus-groups`; not pushed)
**Type**: AFK
**Blocked by**: 01
**Repo**: Backend (`vidyagram-admin`)

## What to build

Finished sessions reach the server and add to the student's per-day and all-time focused time, exactly once.
Spec § "Finished sessions and totals"; app spec § 3.3.

- Models: `FocusSession` (`focus_sessions`, unique `{userId, sessionId}`), `FocusDaily` (`focus_daily`, unique
  `{userId, day}`), `FocusTotal` (`focus_totals`, unique `userId`: `seconds`, `lastFocusedAt`).
- `src/services/vg/focus/sessions.ts`:
  - `validateSession(s, now)` → ok or a reason: `ENDED_BEFORE_START`, `STARTS_IN_FUTURE` (5 min tolerance),
    `FOCUSED_TOO_LONG` (> `endedAt − startedAt` + 60), `OVER_24H` (> 86 400), `BAD_FIELD` (missing or wrong type).
  - `uploadSessions(userId, sessions, now)`: per valid session, in one `startPrimarySession()` transaction,
    insert-only upsert (`$setOnInsert`); only when it really inserted, `$inc` `focus_daily` for `istDay(startedAt)`
    (`services/vg/vgCommon.ts`) and `focus_totals.seconds`, and move `lastFocusedAt` forward to `startedAt`.
    A repeat is `accepted` and adds nothing. Ids are opaque strings (`scheduled_<ms>` included).
  - If an accepted id equals the presence's `sessionId`, set presence idle.
- `POST /me/sessions` in `focusRoutes.ts`. More than 100 sessions or a malformed body → `400 INVALID_PRESENCE`.
  Answer `{accepted: [ids], rejected: [{id, reason}]}`.
- `src/services/vg/focus/numbers.ts`: `memberNumbers(userIds, presenceById, now)` → per user `todaySeconds`,
  `totalSeconds`, `focusedToday`, `lastFocusedAt`, with the live addition (spec § "Member numbers"): add
  `focusedSecondsNow` only for a live or break session that started today (IST) and whose `sessionId` is not in
  `focus_sessions`. Batched: one `$in` read each for today's daily rows, totals and the stored-id check. Used by 03.

## Acceptance criteria

- [ ] Uploading the same batch twice: second answer has the same `accepted`, and daily and total seconds don't move.
- [ ] Two concurrent uploads of the same session add once.
- [ ] A session 23:30–00:40 IST counts fully on the first day.
- [ ] A mixed batch stores the good sessions and lists each bad one with its reason.
- [ ] Uploading the running session sets presence idle.
- [ ] `memberNumbers`: `todaySeconds` for a student mid-session is the same just before and just after the session
      is uploaded (no double count, no gap); `focusedToday` flips at 60 s.
- [ ] `memberNumbers` for 100 users makes a fixed number of queries (assert on a query counter or mock).
- [ ] `tsc` clean; `verify` shows no new failures.

## User stories covered

1, 5
