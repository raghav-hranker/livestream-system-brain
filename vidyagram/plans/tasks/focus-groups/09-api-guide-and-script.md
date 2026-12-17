# API guide for the app team and test-env script

Status: `done (237af0b; not merged)`
**Type**: AFK
**Blocked by**: 06
**Repo**: system-brain

## What to build

What the app team needs to build against the real backend, and a script that proves the backend end to end.

- `vidyagram/reference/focus-groups-api-guide.md`, in the style of the other `*-api-guide.md` files:
  - Base URL `https://backend.vidyagramar.com/api`, so every path is `/api/focus/...`.
  - The four changes from their spec (spec § "Solution"): public list sort by member count with a stable cursor;
    account deletion leaves groups alone and disabled students vanish from lists; blocked words refused with
    `INVALID_NAME` / `INVALID_DESCRIPTION`; the `/api` prefix.
  - Answers to their open questions: limits accepted (100 / 10 / 3); no status hiding in v1; server word list plus
    staff moderation.
  - `rejected[].reason` codes for session uploads, and that a malformed upload body is `400 INVALID_PRESENCE`.
  - That staff may hide, rename or delete a group; a hidden group still works for members and by code.
  - The known v1 limits: open-ended sessions idle after 3 h without the app opening; scheduled windows invisible
    while the app is closed.
- `reference/scripts/vidyagram-focus-groups-smoke.cjs`: takes a base URL and two student tokens (from env, never
  printed). Runs: A creates a private group → B previews and joins by code → A reports focusing, B reads detail and
  sees A live → A uploads the session → numbers don't double → A removes B → B is refused by code → A unbans → B
  rejoins → A deletes. Prints one line per step, PASS/FAIL. Refuses to run against a URL that isn't the test
  environment unless `--prod` is passed. Add it to `reference/scripts/README.md`.

## Acceptance criteria

- [ ] The guide covers every item above and links the app spec copy and the PRD.
- [ ] The script passes against a local backend from the integration branch (`PORT=… DISABLE_CRONS=true`, on a
      local or test database, never prod).
- [ ] The README entry says what it needs and what it changes (creates and deletes one group).

## User stories covered

1–9 (end to end)
