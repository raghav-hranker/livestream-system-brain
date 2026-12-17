# Create a group, my groups, group detail

Status: `done` (backend 1e21c8711, 1437d5e14 on `feat/vg-focus-groups`; not pushed)
**Type**: AFK
**Blocked by**: 02
**Repo**: Backend (`vidyagram-admin`)

## What to build

A student creates a focus group and sees it with every member's live state and numbers. Spec § "Collections",
§ "Groups", § "Member numbers", § "Word list"; app spec § 4.1, 4.2, 4.4, 6.

- Models: `FocusGroup` (`focus_groups`; app spec fields plus `nameKey`, `hiddenAt`, `moderatedName`, `deletedBy`;
  indexes per spec) and `FocusGroupMember` (`focus_group_members`).
- `src/services/vg/focus/names.ts`: trim, collapse inner spaces, length rules (name 3–40, description ≤ 160),
  `nameKey` (lower case, accents folded).
- `src/services/vg/focus/blockedWords.ts`: the matcher (whole words after lower-casing, folding accents and
  collapsing letters repeated 3+ times) and a **draft** list of about 60 English and Hinglish terms, Latin and
  Devanagari, with a header comment `DRAFT: the user reviews this list before release (task 10)`.
- `src/services/vg/focus/groups.ts`:
  - `createGroup`: name / description / visibility checks (`INVALID_NAME`, `INVALID_DESCRIPTION`,
    `INVALID_VISIBILITY`); in one transaction check `ADMIN_LIMIT_REACHED` and `MEMBERSHIP_LIMIT_REACHED`, insert the
    group with a fresh invite code (alphabet per app spec, retry on the unique index), insert the creator as
    `admin`, `memberCount: 1`. Answer `201` with Group detail.
  - `groupSummary` / `groupDetail` builders (app spec § 6.1, 6.2): `liveCount` = members whose derived status is
    focusing; `role` and `isMember` for the caller; `admin: {id, name}`; `inviteCode` null for non-members;
    `bannedCount` for the group admin only.
  - Members per app spec § 6.3 via `derivePresence` (01) and `memberNumbers` (02); names
    `` `${first_name} ${last_name}`.trim() || 'Student' ``, image `profile_pic` if a non-empty string else null;
    sorted focusing → break → idle, `todaySeconds` desc, name. Students with `status: 0` are left out of
    `members` and `liveCount` (ADR 0026).
- Routes: `POST /groups`, `GET /groups/mine` (≤ 10, sorted `liveCount` desc then `joinedAt` desc),
  `GET /groups/:groupId` (refusal order: deleted → 404; banned → `403 BANNED`; private and not a member → 404;
  public non-member → detail without code and with `members: []`).

## Acceptance criteria

- [ ] Create → 201 detail with the creator as the only member, role `admin`, a 6-character code.
- [ ] A 4th group as admin → `409 ADMIN_LIMIT_REACHED`; an 11th membership → `409 MEMBERSHIP_LIMIT_REACHED`.
- [ ] A name with a blocked word (also spaced or with stretched letters) → `400 INVALID_NAME`.
- [ ] Detail for a 100-member group makes a fixed number of queries.
- [ ] A disabled member is missing from `members` and `liveCount` but still counted in `memberCount`.
- [ ] Private non-member → 404; public non-member → no code, empty members; banned user → 403 (insert a ban by hand).
- [ ] `tsc` clean; `verify` shows no new failures.

## User stories covered

2, 5, 7
