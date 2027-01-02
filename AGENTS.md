# Contributing to Pikachu Basketball

These rules apply to everyone who changes this repository: people and coding agents alike. Claude Code reads them through `CLAUDE.md`; Codex, Cursor, Copilot and other agents read this file directly.

## Where things live

- **Design:** [`docs/target-state.md`](docs/target-state.md) is the agreed architecture. Parts of today's code predate it. New and changed code follows the target state; don't rewrite unrelated code in passing.
- **Work:** Linear holds every task. Each pull request belongs to a Linear issue.
- **Design changes** go in the same pull request as the code: update `docs/target-state.md` and its "As of" date, and add a line to [`docs/target-state-changelog.md`](docs/target-state-changelog.md).
- **Runbooks and reference** are in `docs/`. Keep them true in the same pull request that changes what they describe.

## Remote work

Follow the [remote development contract](docs/remote-development.md): explore → retrieve task → bootstrap → implement → validate → deliver. It defines current support, environment exceptions, evidence and human decision boundaries.

## Commands

```text
npm run session:setup # light setup for a cloud session or laptop: pinned Node, npm ci, Docker in a cloud container, which checks run here
npm run agent:setup # bounded setup on the supported disposable Linux worker
npm run doctor     # read-only: tools, which integrations this environment reaches, and their targets (no secrets shown)
npm ci             # install (versions pinned in .nvmrc and packageManager)
npm run dev        # run locally against a throwaway Supabase stack and the Yahoo stand-in (needs Docker)
npm run review:start # the review environment: this commit, signed-in, on this checkout (review:status, review:stop)
npm run validate   # the repo checks CI requires (needs Docker and Chromium); profiles: static (incl. audit), unit, build, database, browser. Does not cover CodeQL or platform-side checks
npm run validate -- iterate # lint, types and tests: fast while working, never enough for review
npm run lint       # ESLint, including the import-boundary, size and code-smell (sonarjs) rules
npm run format     # Prettier (format:check only checks)
npm run knip       # unused or unlisted packages and dead files
npm run audit:deps # high or critical advisories in production dependencies, critical in development ones (needs the npm registry)
npm run check      # TypeScript
npm test           # unit and route tests (npm run test:coverage also enforces the coverage thresholds CI uses, including the per-file floor in tests/coverage-floor.json)
npm run build      # production build
npm run test:db    # database and access-rule tests (needs Docker)
npm run check:migrations # added migrations sort after origin/main's newest; migrations on origin/main never change
npm run load       # 14 simultaneous users against the stand-in, before a release (needs Docker and a build)
npm run test:browser # browser tests of the main flows with accessibility checks (needs Docker and a build)
```

Run `npm run validate` before opening a pull request or asking for a code review (approving a look comes earlier and needs no checks; see [Pull requests](#pull-requests)): it runs the repo checks CI requires — not CodeQL code scanning or the platform-side merge gates recorded in the target state — and fails if any check fails or can't run. Don't call a change done until it passes. A check reported `unavailable` (no Docker or Chromium) is a failure, not a pass; say so in the pull request.

Hosted configuration evidence uses `npm run config:baseline`, `npm run config:capture` and `npm run config:check`; follow the [configuration-check runbook](docs/runbooks/configuration-checks.md). They compare non-secret metadata and never repair hosted settings. Missing metadata is a failed/unavailable check, not a pass.

## Architecture rules

The target state has the detail; these are the rules most often broken.

- **Imports follow the layers.** `shared/domain` imports nothing. `shared/api` imports only `shared/domain` and zod. `server/fantasy` and `server/storage` never import HTTP code. The client never imports `server/`.
- **Yahoo stays behind `FantasyDataSource`** in `server/fantasy`. Every Yahoo response is validated with zod and turned into domain types there; nothing else sees Yahoo's format.
- **Fantasy maths is pure** functions in `shared/domain`: no I/O, no clock, no framework imports. It follows the Fantasy rules in the target state (competition ranks, makes over attempts, missing is not zero).
- **Dependencies are passed in.** Only the composition root reads configuration and constructs implementations. Classes take collaborators through the constructor; nothing creates its own Yahoo client or storage, imports configuration, or keeps state at module level.
- **Errors use the codes in `shared/api`.** Only `server/http` maps them to HTTP status.
- **The client fetches only through the API module and its hooks.** Components never call `fetch`. The URL holds the selected league, team and scope.

## Code rules

- TypeScript strict mode; no `any`. External data enters as `unknown` and passes a zod schema.
- No silent defaults for missing data, and no `catch` that hides a failure.
- Small, single-purpose functions (about 60 lines at most) and files (about 400 lines at most).
- Name things in the product's terms: league, scope, team table, category.
- No dead code, placeholders, commented-out code or debug endpoints.
- Comments explain why, not what. Every exported function and interface has a one-line doc comment.
- Log only at boundaries: one line per request and per Yahoo call. Never log tokens or Yahoo response bodies.

## Tests

- Every behaviour change has tests at the right layer (see Testing in the target state). A bug fix includes a test that fails without it.
- Every client and server file meets the per-file coverage floor. `tests/coverage-floor.json` lists the files that predate it: take a file off when you test it, and never add one.
- Tests are deterministic: fixed clock, no real network, no sleeps, no shared state.
- Never skip, retry or quarantine a failing test; fix the test or the code.
- Recorded Yahoo responses are scrubbed of names and personal details before they are committed.

## Data and security

- Yahoo access is read-only. Tests and automation never call the real Yahoo API. That rule does not cover the owner's own agent: its one scheduled daily Yahoo read (`get_standings`, the signed-in production check, FAN-268) is the owner's use, not automation.
- Never commit, print or log secrets, tokens or keys, and don't read `.env.local`. Never put credentials in fixtures, docs, Linear or pull requests.
- The server never uses the Supabase admin (service-role) key.
- Schema changes are new files in `supabase/migrations`, named with a timestamp later than the newest on `main`; a migration already on `main` is never edited, deleted or renamed — fix forward with a new one (`npm run check:migrations` enforces both), backward compatible with the running app, with access-rule tests in `supabase/tests`. Merging deploys: the migration runs before the code goes live, so removing a column or table takes two merges (stop using it, then drop it).

## Pull requests

- **Approve first, then build.** Mockups, designs, research and anything else that isn't going into the codebase get no pull request: share them directly. Settle a change to what users see with mockups or screenshots first. Until the owner approves the look, don't push, open a pull request or run the full checks. After approval, build, validate and open the pull request.
- Small and single-purpose, on a branch named from the Linear issue.
- Title: `type: summary (ISSUE-ID)`, where type is `feat`, `fix`, `refactor`, `test`, `docs` or `chore`.
- The description says what changed, why, and how it was verified.
- Merged by squash once every check is green.
- A merge is not a finished issue: follow [Issue to review](docs/issue-workflow.md) for claiming an issue, the review record, and checking acceptance after merge.
