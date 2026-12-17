# Release

Status: `ready-for-human`
**Type**: HITL
**Blocked by**: 01 to 09
**Repo**: Backend, admin

## What to do

Each step needs the user's go-ahead; nothing here runs unattended.

1. **Word list review.** The user (or the VG team) reads `src/services/vg/focus/blockedWords.ts`, edits it, and
   the `DRAFT` header comes off.
2. **Checks.** `verify` on both integration branches against `origin/vidyagram-admin`; `/code-review` on each diff
   against `reference/coding-standards.md`; fix or list findings.
3. **Test environment.** Deploy the backend branch to the VG test environment (see memory
   `vidyagram-test-environment`), run `vidyagram-focus-groups-smoke.cjs` there, and check the admin screen
   against it on a Vercel preview.
4. **Send the API guide** to the app team (the user sends it), with the public-sort change called out.
5. **Prod.** Follow the current VG release notes (memory `vidyagram-releases`): rebase on `origin/vidyagram-admin`,
   surgical `dist/` build, push, restart pm2 92; then the admin on Vercel. New collections and indexes are created
   by Mongoose on boot — check `autoIndex` for VG; if it's off, create the indexes by hand first.
6. **After deploy.** Tick "Focus Groups" for admins with a saved screen list (support/moderation staff the user
   names). Smoke the student endpoints on prod with one test account only if the user asks.

## Acceptance criteria

- [ ] Word list reviewed; `DRAFT` removed.
- [ ] Smoke script PASS on the test environment.
- [ ] Prod boot clean; `GET /api/focus/groups/mine` with a test token answers 200 `{groups: []}`.
- [ ] Moderator screen visible to the chosen staff.
- [ ] Ticket statuses set to `done` with commits; README status updated; memory note updated.
