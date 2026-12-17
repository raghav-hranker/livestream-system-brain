# Presence: report and derive

Status: `done` (backend dc04c6ac9 on `feat/vg-focus-groups`; not pushed)
**Type**: AFK
**Blocked by**: None
**Repo**: Backend (`vidyagram-admin`)

## What to build

The first slice: a student's phone reports its Focus mode state, and the server can say what that student is
doing right now. Spec § "Presence: what the server stores and shows"; app spec § 3.1, 3.2, 5.

- `src/models/FocusPresence.ts`: collection `focus_presence`, unique `userId`, fields per app spec § 2.
- `src/services/vg/focus/constants.ts`: `FOCUS_LIMITS` (100 / 10 / 3, used from 03 on), the 120 s grace, the 3 h
  open-ended window, the 2 h break cap, the 5 min clock tolerance, the 24 h session cap.
- `src/services/vg/focus/presence.ts`:
  - `derivePresence(stored, now)` → `{status, session}`, pure. `session` is `null` when idle, else
    `{startedAt, focusedSecondsNow, plannedSeconds, endsAt, breakEndsAt, strict}` (app spec § 6.3). Applies the
    break-runs-out flip, the grace, the 3 h window and the cap on `focusedSecondsNow`.
  - `validatePresenceReport(body, now)` per app spec § 3.1's table; `clientTime` > 5 min ahead clamped to now.
  - `reportPresence(userId, body, now)`: stores unless `clientTime` is older than the stored one (answer 200,
    store nothing). `lastReportAt` = server time. Idle reports may omit every field but `status` and `clientTime`.
  - `heartbeat(userId, now)`: sets `lastReportAt`; no-op while idle or with no document.
- `src/services/vg/focus/refusal.ts`: `FocusRefusal` with a typed code → status map for every code in app spec § 7,
  and a reply helper that writes `{state, msg, code, data}`. Later tasks reuse it.
- `src/routes/focusRoutes.ts` + `src/controllers/focusController.ts`:
  `PUT /me/presence`, `POST /me/presence/heartbeat`. Mount at `/api/focus` in `src/app.ts` after the student auth
  gate. `authenticateToken` on the router; `sessionStudentId(req)` in each handler (refuses admin and half-way
  tokens). Add the routes to `STUDENT_ROUTES` in `src/middleware/studentAuthGate.ts`.
- Both answers: `{status, focusedSecondsNow, endsAt, breakEndsAt}` from `derivePresence` on what is stored now.

## Acceptance criteria

- [ ] Unit tests on `derivePresence` with a fixed clock, one per row of this example: a 3000 s goal started 10:00;
      break 10:20 for 5 min (banked 1200); at 10:23 → break, 1200; at 10:30 with no report → focusing, 1500;
      at 10:55 → focusing, 3000 (capped); at 10:57 → idle.
- [ ] Unit tests: open-ended session focusing at `lastReportAt + 2h59m`, idle at `+3h`; heartbeat moves the window.
- [ ] A report with an older `clientTime` returns 200 and changes nothing; a future `clientTime` is clamped.
- [ ] Each rule in app spec § 3.1's table refuses with `400 INVALID_PRESENCE` and a `code` in the body.
- [ ] An admin token and a half-way token are refused; a missing token is 401.
- [ ] `tsc` clean; `verify` shows no new failures.

## User stories covered

1, 6
