# Public list, search, join, leave

Status: `done` (backend a1530bca5 on `feat/vg-focus-groups`; not pushed)
**Type**: AFK
**Blocked by**: 03
**Repo**: Backend (`vidyagram-admin`)

## What to build

Students find public groups, join one, and leave. Spec § "Groups" (public list, limits, leave); app spec § 4.3,
4.6, 4.10. Keep the logic in `src/services/vg/focus/groupsJoin.ts` so 05 can run in parallel.

- `GET /groups/public?q&cursor&limit` (limit 1–50, default 20):
  - `visibility: public`, `hidden: false`, `deletedAt: null`; groups that banned the caller are left out; groups
    the caller is in are included with `isMember: true`.
  - Without `q`: `memberCount` desc, `_id` desc; opaque cursor encoding both (ADR 0026: **not** live count).
  - With `q` (2–40 chars after trimming, else `400`): case- and accent-insensitive substring on `nameKey` with an
    escaped regex; prefix matches first, then `memberCount` desc; cursor is an opaque offset.
  - `liveCount` computed for the returned page only, in one batched presence read.
  - `{groups: [Group summary], nextCursor}`.
- `POST /groups/:groupId/join`, in one transaction: deleted → 404; banned → `403 BANNED`; private →
  `403 INVITE_REQUIRED`; already a member → `409 ALREADY_MEMBER` with Group detail in `data`; `memberCount` at 100 →
  `409 GROUP_FULL`; caller at 10 groups → `409 MEMBERSHIP_LIMIT_REACHED`. Then insert the membership and increment
  `memberCount`. Answer Group detail. Export the core as `joinGroup(groupId, userId)` for 05 to reuse.
- `POST /groups/:groupId/leave`: not a member → `404 NOT_MEMBER`; group admin with others remaining →
  `409 ADMIN_MUST_TRANSFER`; group admin alone → soft delete (`deletedBy: 'group-admin'`) and answer as a leave;
  else delete the membership and decrement `memberCount`. `data: null`.

## Acceptance criteria

- [ ] Paging through 45 public groups with limit 20 returns each exactly once, in member-count order.
- [ ] Search "cgl" finds "SSC CGL night owls" and "cgl maths", prefix match first; "ÉCOLE" matches "ecole";
      a regex character in `q` is matched literally.
- [ ] Hidden, private, deleted and banned-for-me groups never appear.
- [ ] Two concurrent joins into a group at 99 members: one succeeds, one gets `GROUP_FULL`.
- [ ] Joining a private group by id → `INVITE_REQUIRED`; joining twice → `ALREADY_MEMBER` with detail.
- [ ] Leave rules: member leaves; group admin with others → `ADMIN_MUST_TRANSFER`; sole group admin → group deleted.
- [ ] `tsc` clean; `verify` shows no new failures.

## User stories covered

3
