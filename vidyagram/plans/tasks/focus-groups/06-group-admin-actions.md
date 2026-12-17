# Group admin: edit, remove, ban list, unban, hand over, delete

Status: `done` (backend 779b4cb41 on `feat/vg-focus-groups`; not pushed)
**Type**: AFK
**Blocked by**: 04, 05
**Repo**: Backend (`vidyagram-admin`)

## What to build

The group admin runs the group. Spec § "Groups"; app spec § 4.5, 4.11–4.15. Every action refuses anyone but the
current group admin with `403 NOT_ADMIN`; a deleted group is 404.

- `PATCH /groups/:groupId` `{name?, description?, visibility?}`: same rules and word list as create; switching to
  private takes it off the public list at once. Answer Group detail.
- **Remove a member** `DELETE /groups/:groupId/members/:userId`: self → `400 CANNOT_REMOVE_SELF`; not a member →
  `404 NOT_MEMBER`. One transaction: delete the membership, decrement `memberCount`, add `{userId, bannedAt}` to
  `bans` unless already there. The student's own focus data is untouched. `data: null`.
- `GET /groups/:groupId/bans?cursor&limit` (1–50, default 20): newest first, `{userId, name, image, bannedAt}`, no
  focus numbers; opaque cursor on `bannedAt` + `userId`.
- `DELETE /groups/:groupId/bans/:userId`: not banned → `404 NOT_BANNED`; removes the entry only, does not re-add.
- `POST /groups/:groupId/transfer-admin` `{userId}`: not a member → `404 NOT_MEMBER`; target already group admin
  of 3 → `409 ADMIN_LIMIT_REACHED`; roles and `adminId` swap in one transaction.
- `DELETE /groups/:groupId`: soft delete, `deletedBy: 'group-admin'`, memberships dropped.

## Acceptance criteria

- [ ] Remove → the student is gone from `members`, `liveCount` and their own "my groups", and has a free slot.
- [ ] The removed student is refused with `BANNED` by public join, by code (old and newly issued code) and on detail.
- [ ] After a hand-over the ban still holds, the new group admin sees the ban list and the old one gets `NOT_ADMIN`.
- [ ] Unban → the student can join again by list or code, subject to `GROUP_FULL` and their own limit.
- [ ] `bannedCount` appears for the group admin only; members see null.
- [ ] Delete → the code is `INVALID_CODE`, detail is 404, members' "my groups" drop it.
- [ ] `tsc` clean; `verify` shows no new failures.

## User stories covered

8, 9
