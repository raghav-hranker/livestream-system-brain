# Moderator API as built (ticket 07, backend 1f8c09b16)

All under `/api/admin/focus-groups`, `requireAdmin` + `requireScreenPermission('focus-groups')`.
Success `200 {state: 200, msg: 'ok', data}`; refusal `{state, msg, code, data: null}`.
No token → 401; student token → 403; admin without the screen → 403
`{state: 403, msg: 'You do not have permission to access this resource', data: null}`.

**Row** (`ModeratorGroupRow`): `{id, name, visibility: 'public'|'private', memberCount, groupAdmin: {id, name},
createdAt, hidden, hiddenAt: ISO|null, moderatedName, deletedAt: ISO|null, deletedBy: 'group-admin'|'moderator'|null}`

| Endpoint | Request | `data` |
|---|---|---|
| `GET /` | `q` (name substring or exact invite code, case-insensitive), `visibility=public\|private`, `hidden=true\|false`, `deleted=exclude\|include\|only` (default exclude), `page` (1-based, default 1), `limit` (1–100, default 20). Unknown filter values ignored | `{groups: Row[], total}`, newest first |
| `GET /:id` | — | `Row & {description, members: [{userId, name, image: string\|null, role: 'admin'\|'member', joinedAt}]}`; group admin first then join order; deleted group → `members: []`; unknown/malformed id → `404 GROUP_NOT_FOUND` |
| `POST /:id/hide` | — | `Row` (`hidden: true`, `hiddenAt`; idempotent, keeps the first `hiddenAt`) |
| `POST /:id/unhide` | — | `Row` (`hidden: false`, `hiddenAt: null`) |
| `PATCH /:id` | `{name}` | `Row` with tidied name, `moderatedName: true`. Bad length or blocked word → `400 INVALID_NAME` with the msg to show |
| `DELETE /:id` | — | `Row` with `deletedAt`, `deletedBy: 'moderator'`; `memberCount` kept as it was |

Hide/unhide/rename/delete on a deleted or missing group → `404 GROUP_NOT_FOUND`. The member view includes disabled
students. Every write leaves an `auditlogs` row.

# For the API guide (ticket 09): deviations found while building

- New error code `400 INVALID_QUERY` (ticket 04): public-list `q` not 2–40 chars after trimming, or a cursor the
  list didn't issue. An empty `?q=` is treated as no search. `limit` is clamped to 1–50, not refused.
- Join by id on a private group you're already in answers `409 ALREADY_MEMBER` (with detail), not `INVITE_REQUIRED`.
- New-code endpoint (ticket 05): a private group the caller isn't in answers `404 GROUP_NOT_FOUND`, not `NOT_ADMIN`.
- A malformed invite code (not 6 chars of the alphabet) answers `INVALID_CODE` and counts towards the limit.
- Hand-over (ticket 06) answers the Group detail as the old group admin now sees it; the app spec gave no shape.
- A bad ban-list cursor answers `400 INVALID_QUERY`.
