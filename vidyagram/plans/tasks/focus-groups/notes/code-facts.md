# Code facts for focus groups (read 2026-12-17)

Backend `origin/vidyagram-admin` `3891c74f6`, admin `origin/vidyagram-admin` `5fcede61`. Pointers only; open the
files for detail.

## Worktrees

- Backend integration: `~/Projects/worktrees/vg-focus-groups-backend`, branch `feat/vg-focus-groups`.
  `node_modules` → `~/Projects/worktrees/vg-backend/node_modules`, which lacks `xlsx` (added to package.json
  upstream): tsc/test failures about `xlsx` are pre-existing, `verify` sorts them out.
- Admin integration: `~/Projects/worktrees/vg-focus-groups-admin`, branch `feat/vg-focus-groups`,
  `node_modules` → `~/Projects/quicktricks-admin/node_modules`.
- Ticket worktrees: `~/Projects/worktrees/vg-fg-<NN>-backend` / `-admin`, branch `feat/vg-focus-groups-<NN>`,
  cut from the integration branch tip, same `node_modules` link.

## Backend

- Express + TS under `src/`. Mount routers in `src/app.ts` with `app.use('/api/...', router)`; student `/api`
  routes come after `app.use(studentAuthGate(...))` (~line 847).
- Student auth: `authenticateToken` (`src/middleware/authMiddleware.ts:143`), id `req.user.user_id`;
  `sessionStudentId(req)` in `src/middleware/sessionStudent.ts` refuses admin and half-way tokens.
  `STUDENT_ROUTES` list in `src/middleware/studentAuthGate.ts`.
- Admin auth: `requireAdmin` (`authMiddleware.ts:208`) + `requireScreenPermission(key)`
  (`src/middleware/screenPermissionMiddleware.ts:77`). Template: `src/routes/bannedUserRoutes.ts`
  (mounted `/api/admin/banned-users`, app.ts ~941).
- Envelope: inline `res.status(s).json({state, msg, data})`. Refusal-with-code pattern: `MoveRefusal` in
  `src/controllers/adminCourseFolderMoveController.ts`.
- Transactions: `startPrimarySession()` (`src/utils/primarySession.ts`) + `session.withTransaction`, throw a
  refusal inside to abort. Prod reads from secondaries, so transactional reads must use this.
- User: `src/models/User.ts` — `first_name`, `last_name`, `profile_pic` (Mixed), `status` (0 = disabled).
  Name/image as in `src/controllers/vgTestsController.ts:53,88`.
- IST: `istDay(d)` and `istPeriodStart` in `src/services/vg/vgCommon.ts` (~73-90).
- Redis: `getRedis()` (`src/config/redis.ts`, may return null). Fail-open per-user limiter to copy:
  `src/utils/forgotPasswordLimit.ts`. Prefix keys `vg:focus:`; the test backend has written to prod Redis.
- Audit: a global Mongoose hook writes admin writes to `auditlogs` when `AUDIT_TRAIL=on`.
- Account deletion: `disableOwnAccount` in `src/controllers/userController.ts` only sets `status: 0`; do not hook it.
- Domain: `CONTEXT.md` § Focus groups; `docs/adr/0026-focus-presence-derived-on-read.md`.

## Admin

- Next.js App Router. Screen = `app/admin/<key>/page.tsx` → `components/admin/<X>Dashboard.tsx`, hooks in
  `hooks/api/use-<x>.ts`.
- Register a key in `components/Sidebar.tsx` `navigationItems`, `lib/permissions.ts` `ALL_SCREEN_KEYS`,
  `components/admin/AdminForm.tsx` `SCREEN_GROUPS`.
- Template: Blocked Users — `app/admin/banned-users/page.tsx`, `components/admin/BannedUsersDashboard.tsx`,
  `hooks/api/use-banned-users.ts`.
