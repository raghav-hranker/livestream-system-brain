# reference/scripts — index

<!-- This branch (feat/vg-focus-groups-plans, cut from main) has no reference/scripts/README.md; the full index lives on
     vidyagram-admin. When the branches meet, move the entry below into that file's Vidyagram list and drop this copy. -->

## Vidyagram

- `vidyagram-focus-groups-smoke.cjs <baseUrl> [--prod]` — **writes**: two-student end-to-end check of the focus groups student API (`/api/focus/...`), one PASS/FAIL line per step: A creates a private group, B previews and joins by code, A reports focusing and B sees A live, A uploads the session and A's numbers don't double (re-upload too), A removes B, B is refused by id and code, A unbans, B rejoins, A deletes. Needs Node 18+, `FG_TOKEN_A` and `FG_TOKEN_B` (two different student tokens, never printed; A group admin of fewer than 3 and both in fewer than 10 groups) and a backend with the focus groups routes. Changes: creates and deletes one group (also on failure); stores one finished ~2-minute session in A's focus history, which stays; sets A's presence focusing then idle. Refuses any host but localhost, a private IP or one in `FG_SMOKE_TEST_HOSTS` unless `--prod`. Run it more than 2 min after IST midnight. Ticket: `vidyagram/plans/tasks/focus-groups/09-api-guide-and-script.md`.
