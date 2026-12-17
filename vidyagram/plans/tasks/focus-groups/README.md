# Focus groups: tasks

Spec: [`../../spec-vidyagram-focus-groups.md`](../../spec-vidyagram-focus-groups.md). Tenant: vidyagram only.
App team's request: [`../../../reference/focus-groups-backend-spec-app-team.md`](../../../reference/focus-groups-backend-spec-app-team.md)
("the app spec"). Domain: backend `CONTEXT.md` § Focus groups and ADR 0026.

| # | Task | Repo | Type | Blocked by |
|---|---|---|---|---|
| 01 | [Presence: report and derive](01-presence.md) | backend | AFK | None |
| 02 | [Session upload and totals](02-session-upload.md) | backend | AFK | 01 |
| 03 | [Create a group, my groups, group detail](03-create-and-detail.md) | backend | AFK | 02 |
| 04 | [Public list, search, join, leave](04-public-list-join-leave.md) | backend | AFK | 03 |
| 05 | [Invite codes: preview, join by code, new code, limiter](05-invite-codes.md) | backend | AFK | 03 |
| 06 | [Group admin: edit, remove, ban list, unban, hand over, delete](06-group-admin-actions.md) | backend | AFK | 04, 05 |
| 07 | [Moderator API](07-moderator-api.md) | backend | AFK | 03 |
| 08 | [Moderator screen](08-moderator-screen.md) | admin | AFK | 07 |
| 09 | [API guide for the app team and test-env script](09-api-guide-and-script.md) | system-brain | AFK | 06 |
| 10 | [Release](10-release.md) | backend, admin | HITL | 01 to 09 |

Order: 01 → 02 → 03 in sequence (each builds on the last's collections and router). After 03, tasks 04, 05 and 07
can run in parallel: 04 and 05 keep their handlers in their own service files (`groupsJoin.ts`, `invites.ts`) and
add routes in separate blocks of `focusRoutes.ts`; 07 has its own route file. 08 needs 07's API. 06 needs both
join paths to prove a removed student can't rejoin.

## Working-copy rules

- Backend: branch `feat/vg-focus-groups`, worktree `~/Projects/worktrees/vg-focus-groups-backend`, off
  `origin/vidyagram-admin` `3891c74f6`. It already holds the glossary section and ADR 0026 (`ba1597104`).
  Parallel tasks use their own worktrees and branches cut from it, merged back by the integration step.
- Admin: branch `feat/vg-focus-groups` off `origin/vidyagram-admin`, a fresh worktree
  `~/Projects/worktrees/vg-focus-groups-admin`. Never the shared `vidyagram-admin-ui` worktree.
- Logic in `src/services/vg/focus/`, thin controllers, `src/routes/focusRoutes.ts` for students.
- `scripts/qt-tasks.sh tsc <worktree>` while editing; `verify <worktree> origin/vidyagram-admin` before reporting.
- Backend `dist/` is built only at release (10). Commits use the work email, no co-author line. No push before 10.

## Status

Created 2026-12-17. Nothing built.
