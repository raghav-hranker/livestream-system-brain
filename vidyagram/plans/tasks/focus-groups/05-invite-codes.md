# Invite codes: preview, join by code, new code, limiter

Status: `done` (backend 92124dc95, merged 80586fa0c on `feat/vg-focus-groups`; not pushed)
**Type**: AFK
**Blocked by**: 03
**Repo**: Backend (`vidyagram-admin`)

## What to build

A student joins any group, public or private, with its invite code, and can't guess codes. Spec § "Groups"
(invite preview / join by code); app spec § 4.7, 4.8, 4.9, 6.4. Keep the logic in
`src/services/vg/focus/invites.ts` so 04 can run in parallel; once 04 lands, join by code calls its
`joinGroup` core (until then, a local stub with the same checks, replaced at merge).

- Lookup: code upper-cased, `deletedAt: null`. Not found → `404 INVALID_CODE`.
- Limiter `src/services/vg/focus/inviteLimiter.ts`, copying `src/utils/forgotPasswordLimit.ts`: Redis key
  `vg:focus:invite-fail:<userId>`, INCR then EXPIRE 3600 on the first hit, 1 s timeout; Redis null, down or slow →
  allow. Checked before the lookup: at 20 failures → `429 TOO_MANY_ATTEMPTS`. Only `INVALID_CODE` counts; preview
  and join share the counter.
- `GET /groups/invite/:code` → Invite preview: Group summary fields plus `isBanned` and `isFull`; never members or
  the code. Works for hidden and private groups.
- `POST /groups/invite/:code/join` → same answers and errors as join (04), never `INVITE_REQUIRED`.
- `POST /groups/:groupId/invite-code` (group admin only, else `403 NOT_ADMIN`): new code, retry on clash, the old
  one stops at once. `{inviteCode}`.

## Acceptance criteria

- [ ] Preview of a private group by code shows name, member count, live count, `isBanned`, `isFull`.
- [ ] `k7mq2x` finds `K7MQ2X`; the old code after a new one is issued → `INVALID_CODE`.
- [ ] 20 wrong codes in an hour → the 21st call (even with a good code) is `429`; a valid code never counts.
- [ ] With Redis returning null and with Redis timing out, lookups still work.
- [ ] Join by code into a private group works; banned → `BANNED`; full → `GROUP_FULL`.
- [ ] A member who isn't the group admin calling new-code → `NOT_ADMIN`.
- [ ] `tsc` clean; `verify` shows no new failures.

## User stories covered

4, 7
