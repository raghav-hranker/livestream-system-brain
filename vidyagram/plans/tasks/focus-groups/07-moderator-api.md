# Moderator API

Status: `done` (backend 1f8c09b16 on `feat/vg-focus-groups`; not pushed)
**Type**: AFK
**Blocked by**: 03
**Repo**: Backend (`vidyagram-admin`)

## What to build

Staff endpoints behind the Focus Groups screen. Spec § "Moderator API (backend)".

- `src/routes/adminFocusGroupRoutes.ts` mounted at `/api/admin/focus-groups` in `src/app.ts`, with `requireAdmin`
  and `requireScreenPermission('focus-groups')`, like `src/routes/bannedUserRoutes.ts`. Register `focus-groups`
  wherever the backend lists screen keys (check `screenPermissionMiddleware.ts` and its callers).
- `src/services/vg/focus/moderation.ts`, writes through Mongoose models so the `auditlogs` hook records them:
  - `GET /` — `q` (name substring on `nameKey`, or an exact invite code), `visibility`, `hidden`, `deleted`
    (`exclude` default, `include`, `only`), `page`, `limit` (≤ 100, default 20), newest first. Row: `id`, `name`,
    `visibility`, `memberCount`, `groupAdmin: {id, name}`, `createdAt`, `hidden`, `hiddenAt`, `moderatedName`,
    `deletedAt`, `deletedBy`. Plus `total`.
  - `GET /:id` — the row plus `description` and `members: [{userId, name, image, role, joinedAt}]`. No ban list,
    no invite code, no presence or focus numbers.
  - `POST /:id/hide` / `POST /:id/unhide` — set `hidden: true, hiddenAt: now` / `hidden: false, hiddenAt: null`.
  - `PATCH /:id` `{name}` — name rules and word list from 03; sets `moderatedName: true`.
  - `DELETE /:id` — soft delete with `deletedBy: 'moderator'`, memberships dropped. Deleted groups refuse the other
    writes with 404.
- House envelope; refusals `{state, msg, code, data: null}` via `FocusRefusal`.

## Acceptance criteria

- [ ] A student token → 401/403; an admin without the `focus-groups` screen → 403; with it → 200.
- [ ] Search by exact code finds a private group; by name substring finds it too.
- [ ] Hide → the group leaves the public list, but members' detail and join by code still work; unhide restores it.
- [ ] Rename to a blocked word → `400 INVALID_NAME`; a good rename sets `moderatedName` and students see the new name.
- [ ] Delete → members lose it, code stops, row shows `deletedBy: 'moderator'` with `deleted=include`.
- [ ] Each write leaves an `auditlogs` row (check with `AUDIT_TRAIL` on in the test setup, or assert the hook ran).
- [ ] `tsc` clean; `verify` shows no new failures.

## User stories covered

10
