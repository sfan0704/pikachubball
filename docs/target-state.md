# Pikachu Basketball target state

**As of 2027-01-02.** The agreed end state for how Pikachu Basketball is built, run and delivered. It is the single source of truth for the architecture: other docs, `AGENTS.md` and new code follow it. Parts of today's code predate it. Changes to it are made by pull request, with a line added to [the changelog](target-state-changelog.md).

Constraints: anything-agnostic — version-control, deployment-platform and CI agnostic. Platform features may be used but must never be load-bearing for correctness or security; every platform guarantee needs an in-repo equivalent or a recorded deployment assumption (see [Deployment assumptions](#deployment-assumptions)). React/Vite and Express, Yahoo-only sign-in, at most 14 concurrent users, free plans. Vercel, Supabase and GitHub are the current choices, not constraints.

## Overview

A single Vercel project serves the React app and an Express API from one origin. Supabase provides Yahoo sign-in and a small Postgres database whose access rules keep each user's data private. Yahoo's Fantasy API is the only source of fantasy data and is read live; the database holds only what Yahoo can't return on demand. The server returns one table of team stats per league and scope, plus the [daily-stats datasets](#daily-stats) (a team's day, game logs, player stats and lists), and the client computes every view from them. GitHub holds everything that defines the system, and nothing reaches production without passing its checks.

```mermaid
flowchart LR
    B["Browser<br>React SPA<br>computes views"] --> V["Vercel CDN"]
    B -->|"/api, same origin"| F["Express function"]
    F --> SA["Supabase Auth<br>Yahoo sign-in"]
    F -->|"per-user access rules"| DB["Postgres<br>connections, leagues,<br>preferences"]
    F --> DS["FantasyDataSource<br>validates and normalizes"]
    DS --> YF["Yahoo Fantasy API"]
```

### Product scope

- Sign in with Yahoo and sign out; delete your data (the account and everything stored for it). The header has a theme switch icon and an Account icon; Account opens a small menu with Agents, Sign out and Delete my data (which asks first in a small dialog), the same at every width. Signing in is always with Yahoo, so there is no separate disconnect.
- Pick one of the user's Yahoo fantasy basketball leagues, grouped by season and labelled preseason, active or finished; return to the last one used. A compact header (the FAN-88 shell) always shows the league, which is also the league switcher, the period shown and how fresh the data is; Matchup, Players, League and Analytics are tabs at the bottom on a phone and in the header's bar from 768 px (FAN-150, see [Responsive layout](#client)).
- Daily stats (FAN-88 mockup): **Matchup** for any day of the season or any scoring week so far, against Yahoo's opponent or any other team in the league, with per-player cards, live game state and comparison with season averages. A period control stays at the top of the sticky block, above the score card, on every Matchup view: a Day | Week bar, arrows that step one day or week (from the season's first day or week 1 to today or this week), a picker of every week so far with its days, and a link back to today or this week when away from it. The opponent reads "vs Team" on the score card and opens a list with Yahoo's opponent first, marked "Your matchup"; a past day's score card and totals are that day's week against that week's real opponent (FAN-205); **Players** with owned, available and waiver lists, Season, Last 7 and Last 30 averages (Last 7 and Last 30 coloured against the season average), tonight, tomorrow and back-to-back filters, position, NBA team and games left in a Filters sheet, and a sort menu that reorders the page shown (FAN-128). Yahoo can't filter on NBA team, schedule or games left, so when they leave a page short the screen reads Yahoo's next pages of the same list and fills the page with up to 25 matches, reading at most 8 Yahoo pages (200 players) per page shown; Next 25 continues from the first match not yet shown (FAN-166); **League** for the season or a week, with a Standings | Categories bar (FAN-142): Standings ranks teams by the official record and shows W–L–T, all-play place, per-game place (FAN-171) and luck, each column sortable (`?sort=record|all-play|per-game|luck`); Categories is a rank grid over the league's own categories, a header sorting by that category and showing its totals. The URL holds the view, sort and picked category (`?view=`, `?sort=`, `?category=` after the period), so links and back keep them. Tapping a team opens a popover with its category ranks, roster, draft price and latest acquisition. League has no other view tabs (FAN-124): the grid's colours replace the old heatmap and comparison, the popover the old roster view, and Matchup the old head-to-head.
- **Analytics** (FAN-229): the [daily report](#daily-report) for the league and team in the URL, in two views behind a toggle, each with its own URL and read only when shown. **Daily recap** (`…/analytics`, opens first) covers the last finished NBA day: for the user's team, then this week's opponent, a table of players by the league's categories. A cell shows how far the game was from the player's last 30 days, and only when that is unusual; the likely cause, such as a blowout, sits with the name. A name opens the player's full stats and everything that was checked. **Weekly outlook** (`…/analytics/weekly`) splits the difference from the opponent in each category into games played and how players performed, predicts the final difference, then lists the available players with their season averages, sorted for this week or for the rest of the season. This week (FAN-252) is in the [streaming order](#fantasy-rules): each row leads with the category wins one open spot adds and, in gray, the player's own part; a row under the headings has the chance to win each category now; filled days count and outlined ones fit but don't. A line says what each number of adds brings and opens to what each one adds, and nothing on the page picks a number of adds. A name opens the plan: start or wait, and each unpunted category's chance now, after the player's own nights and with later adds, which are never named. A note says the wins leave out what dropping someone costs. When there is no order, a sentence says why and Rest of season still works; in a week without an opponent the list goes by what the games add, every unpunted category counting the same. Of both lists, players out for the season aren't listed. A line above each view's cards says what its numbers cover (FAN-246): the recap's date, whose games are all final, and the week so far with how many live games it includes. Both tables show the league's categories in its order; the recap puts attempts under their percentage unless the league counts them as a category. It gives facts and never says whom to add or drop, and it leaves the score and stat lines to Matchup. The user picks the categories they punt once per team, saved to their account; until they choose, the available players aren't listed. What wasn't checked says so and is never shown as a no.
- **Agents** (FAN-172): each user can connect their own AI agents to Pikachu's read-only [MCP server](#agent-connector) and manage them in the Account menu.
- A "Fantasy data provided by Yahoo Fantasy" line on every screen.
- Phone and desktop layouts, light and dark themes.

Supported leagues are Yahoo head-to-head category leagues, with whatever categories and number of teams the league uses; the usual nine are FG%, FT%, 3PM, PTS, REB, AST, STL, BLK and TO. A category the app can't build itself still loads, marked unavailable where the app combines stats (see [Fantasy rules](#fantasy-rules)). Other scoring formats show an "unsupported scoring" message instead of guessed rankings. All Yahoo access is read-only. NBA schedules and game state are shown only as Yahoo returns them. Next 7 projected is out of scope until FAN-94 is decided; the design keeps a [slot for it](#daily-stats) that is off by default. Chat, AI assistance inside Pikachu and draft tools are out of scope; users bring their own agents through the [agent connector](#agent-connector).

### Principles

1. **Git defines the system.** Code, schema, routing and settings are in the repo. Dashboard-only settings are checked against the repo automatically or recorded as deployment assumptions; a dashboard change updates the record in the same change.
2. **Only checked changes reach production.** Every change goes through a pull request with passing checks, and every deploy is verified.
3. **Environments stay apart.** Each has its own database, users, keys and secrets. The few shared items are named, justified and guarded.
4. **Yahoo is the source of truth.** Fantasy data is read live. The app stores only tokens, each user's leagues, their preferences and their punts.
5. **Yahoo's format stops at the boundary.** Everything behind `FantasyDataSource` and `DailyStatsSource` works with typed, validated data.
6. **Pure core, thin edges.** Fantasy logic is pure functions; I/O sits in small adapters that are passed in, never reached for.
7. **Stay small.** Free plans, one serverless function, one small database, no background jobs in the app. Add infrastructure only for a measured need.

## System

### Platforms

| Platform | Role | Why it fits |
|---|---|---|
| GitHub | Source, reviews, security scanning | Free for a public repo, including code and secret scanning; Vercel and Supabase integrate with it directly |
| GitHub Actions | Checks, deploy jobs and all scheduled work | Runs the full test suite, including a throwaway Supabase database, at no cost |
| Vercel | Hosting for the SPA and Express API | Supports Vite and Express directly; one origin; a preview per branch; one-click rollback |
| Supabase Auth | Yahoo sign-in and sessions | Handles the security-sensitive parts of OpenID Connect and hands the app the Yahoo tokens at sign-in |
| Supabase Postgres | Per-user storage | The database enforces that users see only their own rows, tested in CI |
| Yahoo Fantasy API | All fantasy data | The only source for private league data; one registered app, `PikachuBball` |

### Trust boundaries

```mermaid
flowchart LR
    B["Browser<br>untrusted"] -->|"HttpOnly session cookie"| F["Express function"]
    F -->|"user's session +<br>publishable key"| DB["Postgres<br>access rules decide"]
    F -->|"user's Yahoo token"| Y["Yahoo<br>untrusted input"]
    GA["GitHub Actions"] -->|"admin credentials"| DB
```

- **The browser is untrusted.** It never sees tokens, and every key it sends is checked on the server.
- **The server holds** the publishable Supabase key, the token encryption key and the Yahoo client secret, and acts as the signed-in user. It never holds the Supabase admin key, so the database's access rules apply to everything it does.
- **Admin credentials** exist only in GitHub environments, for migrations and scheduled jobs.
- **Stored rows limit, Yahoo decides.** Users can write their own rows through Supabase's Data API, so a stored league only limits what the server will request; Yahoo decides what the user can actually read. For the same reason, no stored data is shared between users.
- **Yahoo responses are untrusted input** and are validated before use.
- **Admin power lives in the database.** The [feature access](#feature-access) admin functions check the caller themselves: a live browser session (no `client_id`) of an account in `app_admins`. Only SQL in the Supabase dashboard adds an admin ([runbook](runbooks/admin-access.md)); no migration, function or route can.
- **Agents are untrusted callers** like the browser. They reach only `/mcp`, with a bearer token that is bound to one user, read-only and refused everywhere else (see [Agent sign-in](#agent-sign-in)).
- **Tokens** are encrypted with AES-256-GCM, bound to their owner and purpose, and refreshed with a version check so racing refreshes can't overwrite each other.
- **Sessions** are HttpOnly, Secure, SameSite=Lax cookies. Every API response is private and uncacheable.
- **Security headers** on every response: a strict Content Security Policy allowing only the app's own origin, HSTS, `X-Content-Type-Options: nosniff`, a same-origin referrer policy, no framing, and a `Permissions-Policy` that turns off camera, microphone, location, motion sensors, payment and USB. No `Cross-Origin-Opener-Policy`: `same-origin` would cut an agent's sign-in popup off from the page that opened it.

### Sign-in and Yahoo tokens

```mermaid
sequenceDiagram
    participant B as Browser
    participant F as Express function
    participant SA as Supabase Auth
    participant Y as Yahoo
    participant DB as Postgres
    B->>F: GET /api/auth/yahoo
    F->>SA: Start Yahoo sign-in (PKCE)
    F-->>B: Redirect to Supabase, then Yahoo
    B->>Y: Consent (openid profile email fspt-r)
    Y-->>SA: Authorization code
    SA-->>B: Redirect to /api/auth/callback
    B->>F: GET /api/auth/callback?code
    F->>SA: Exchange code for session
    SA-->>F: Session + Yahoo tokens
    F->>DB: Save encrypted Yahoo tokens
    F->>Y: Read the user's leagues and teams
    F->>DB: Save user_leagues
    F-->>B: Session cookie, redirect to the app
```

- **One sign-in.** Signing in with Yahoo through Supabase both creates the app session and grants Fantasy read access (`fspt-r`); there is no separate "connect Yahoo" step. The authorize request sends `prompt=login`, so Yahoo asks who is signing in even when the browser is still signed in to Yahoo itself; the app can't sign the browser out of Yahoo.
- **Identity** is the verified Yahoo subject from the `custom:yahoo` provider with issuer `https://api.login.yahoo.com`, never an email match. The stored Yahoo identity must belong to the signed-in Supabase user.
- **League sync never blocks sign-in.** If reading the user's leagues fails during the callback, sign-in still completes and the leagues are fetched on the first request for them.
- **Refresh.** Within a minute of expiry, the server refreshes the Yahoo access token with the client secret and saves it with a version check. If another instance refreshed first, the server uses that token. A rejected refresh means `YAHOO_RECONNECT_REQUIRED`, and the user signs in again.
- **Sign-out** ends the Supabase session. Every protected request checks the signed JWT session identifier against a caller-owned row in `auth.sessions`; a copied pre-logout cookie is rejected even before JWT expiry, and unavailable checks fail closed. Deploy the additive migration before the code that requires it.
- **One database call per request.** A protected request verifies the access token's signature locally (`getClaims`) and makes no auth-server lookup. It then makes one authenticated-only RPC, `load_request_access`, that takes no user id: it checks the session above, reads the caller's Yahoo identity from `auth.identities`, and reads ahead whether the route's league is theirs and their encrypted Yahoo tokens. A session that has ended gets nothing back. Storage serves the read-ahead league check and the first token read; later token reads (a refresh race) go to the database. **Account deletion** (Delete my data) first revokes the grant at Yahoo, ends the session and leaves for the sign-in page, which says the data was deleted and whether Yahoo confirmed the revocation. It goes through a database function a signed-in user can run only on their own account; it removes their Supabase user and, through cascading deletes, every row they own.

### Configuration

One zod schema parses all configuration once at startup in the composition root; the app refuses to start if anything is missing or malformed.

| Variable | Holds | Secret |
|---|---|---|
| `APP_ORIGIN` | The app's public origin, for redirects | No |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | The environment's Supabase project | No; the key is public by design |
| `ENCRYPTION_KEY`, `ENCRYPTION_KEY_VERSION`, `ENCRYPTION_KEY_PREVIOUS` | 32-byte keys for stored Yahoo tokens: the current one with its version number (default 1, raised by one at each rotation), and the previous one (the version below) only during a rotation | Yes; one per environment |
| `YAHOO_CLIENT_ID`, `YAHOO_CLIENT_SECRET` | The `PikachuBball` app, for token refresh | The secret is |
| `YAHOO_PROVIDER_REDIRECT_URI` | The Supabase callback registered with Yahoo | No |
| `NODE_ENV`, `TRUST_PROXY` | Runtime mode and proxy handling | No |
| `BBM_OWNER_USER_ID`, `BBM_PROJECTIONS_URL` | The one Pikachu user whose agents get the Basketball Monster tools, and their Daily Projections CSV link (see [Agent connector: Basketball Monster](#agent-connector-basketball-monster)). Both valid turn the tools on; anything less leaves them off with a startup warning; production only | The link is: a Vercel production Sensitive variable the owner sets in Vercel, never in GitHub, the repo, preview or local env |
| `PROJECTIONS_TRIGGER_SECRET` | The shared secret the Supabase timer sends to start a [projection snapshots](#projection-snapshots) check, at least 32 URL-safe characters, same value as Vault's `projections_trigger_secret`. Missing means only the owner's agent can start one; malformed is ignored with one startup warning; production only | Yes: a Vercel production Sensitive variable |
| `PROJECTIONS_RECORDER_DATABASE_URL` | The `projections_recorder` role's connection, for the scheduled [projection snapshots](#projection-snapshots); needs `BBM_PROJECTIONS_URL`. Missing or malformed leaves the collector off with one startup warning; production only | Yes: a Vercel production Sensitive variable |

### Environments

This table is the agreed destination. There is no hosted dev and no staging (owner decision, 2026-10-18): pull request checks and the review environment stand in for it. Deploys are on (CAR-139, 2026-10-19): merge = deploy — when CI passes on a `main` commit, the *Deploy* workflow migrates and deploys exactly that commit. See the [dated inventory](reference/infrastructure-inventory.md#environment-tiers) for current state and the [remote development contract](remote-development.md) for worker authority.

| Environment | Purpose | Supabase | Yahoo | Who signs in |
|---|---|---|---|---|
| Local | Development and tests on a laptop or remote worker | Throwaway local database | Stand-in that replays recorded responses | Test users |
| CI | The same tests on every pull request | Throwaway local database | Stand-in | Test users |
| Preview | A build of each feature branch, as a build check | None | None | Nobody |
| Review | A throwaway, signed-in copy of one commit, so a reviewer or agent can see the change working | Throwaway local database | Stand-in | Synthetic users |
| Prod | Deployment of each `main` commit that passed CI, for the league | `Pikachu Basketball` | `PikachuBball` | League members |

#### Disposable development

- `npm ci` and `npm run dev` run the whole app on a laptop or a remote worker with Docker against the throwaway Supabase stack and the Yahoo stand-in. No hosted credentials are needed or kept locally.
- The local server (`npm run dev`, `npm start`) listens on `127.0.0.1` only, and Vite's dev middleware answers only to `localhost` and `127.0.0.1`. Reaching it from another device (a phone on the same Wi-Fi) is an explicit opt-in: `LISTEN_HOST` names the address to listen on, and a host name given there is also allowed. Vercel never runs this server.
- **The Yahoo stand-in** replays recorded responses through the real transport, and can also simulate timeouts, 429s, 5xx errors and expired tokens.
- **Recorded responses** are captured by the owner with a repo script against real Yahoo, scrubbed of names and personal details, and refreshed each season. League identifiers are renumbered to synthetic IDs during scrubbing (distinct leagues stay distinct), the capture refuses to write a recording that still carries a non-allowlisted identifier, and a repo-wide scan guards every tracked text file against real league IDs in any form.
- **A seed script** creates two synthetic users with leagues; the browser tests use the same seed.

#### Separation

#### Review environment

Vercel previews stay build-only. Seeing a change working, signed in, happens in a **review environment**: the exact commit's production build, a throwaway local Supabase stack with synthetic managers and the Yahoo stand-in, started the same way the browser tests start it.

- **Where:** on a GitHub Actions runner for every pull request, or on the worker making the change (its own stack and ports). Nothing is hosted, and there is no public URL.
- **Identity and access:** synthetic managers only, through the local-only `/api/dev/login`, which stays limited to loopback. No real Yahoo tokens, no hosted database, no secrets: the job runs on `pull_request`, so pull requests from forks get the same environment with nothing to misuse.
- **Evidence:** a reviewer or agent gets screenshots of each main screen and the Playwright trace, uploaded as an artifact named after the commit (`review-<commit>`), with the commit printed on every page by `/api/health`. An agent on its own worker can open the app at its workspace address instead.
- **Lifetime and teardown:** it lives for one job or one session. The runner is destroyed after the job; on a worker, `npm run stack:stop` removes the stack, and the job checks that none of its containers remain.

Each environment keeps separate database, users, encryption key, sessions and redirect allowlist. Preview has no database or sign-in. Only production holds real credentials.

| Resource | Local / CI | Preview | Prod |
|---|---|---|---|
| Database and users | Throwaway | None | Prod project |
| Encryption key | Fixed test value | None | Prod only |
| Supabase database password | Local only | None | GitHub `production` environment, approval required |
| Sign-in redirect allowlist | Local callback | None | The production callback only |
| Yahoo app and secret | None | None | `PikachuBball` |
| Vercel variables | — | No Supabase or Yahoo values | Production scope only |

**Yahoo secret.** Yahoo grants Fantasy access to one app only. Its secret exists in two places, the minimum: the Supabase sign-in provider and Vercel's Production scope (plus the owner's password manager). If it's exposed, regenerate it in Yahoo and update both.

## Code

### Layout and dependency rules

The code is organized by concern. A lint rule enforces which module may import which.

```mermaid
flowchart TD
    C["client/<br>pages, features, ui, API module"] --> API["shared/api<br>zod contracts, error codes"]
    C --> D["shared/domain<br>pure maths and types"]
    H["server/http<br>composition root, routes,<br>middleware, error mapping"] --> API
    H --> SV["server/services<br>use cases"]
    SV --> FS["server/fantasy<br>FantasyDataSource, Yahoo client, parsers"]
    SV --> ST["server/storage<br>repositories"]
    FS --> D
    ST --> D
    API --> D
```

| Module | May import | Never |
|---|---|---|
| `shared/domain` | Nothing | I/O, Express, React, Yahoo shapes |
| `shared/api` | `shared/domain`, zod | Server or client code |
| `server/fantasy` | `shared/` | HTTP, storage. It is the only code that knows Yahoo's format |
| `server/storage` | `shared/` | HTTP, Yahoo |
| `server/services` | `shared/`, the interfaces of `server/fantasy` and `server/storage` | HTTP; concrete implementations |
| `server/http` | Everything on the server, `shared/` | Business logic in routes or middleware |
| `client/` | `shared/` | `server/`; `fetch` outside the API module |

### Server

- **Where computation lives.** Yahoo parsing lives in `server/fantasy`, behind `FantasyDataSource`, which returns validated domain types. Fantasy maths (category ranks, totals, category-by-category comparisons, percentages from makes and attempts) is pure functions in `shared/domain`, run on the client. The server checks access, fetches, normalizes and returns the team table; it builds no view-specific responses. The one exception is the daily report (FAN-229): its rules read about 600 players, far too much to send to a browser, so the server runs them and returns the result, with the same code that answers agents.
- **Use cases.** Each endpoint maps to one service function (list leagues, get a league scope, get a daily-stats dataset, delete the account) that takes the request context and its inputs.
- **Per-request context.** Middleware builds one context per request: the signed-in user, owner-scoped repositories, one lazily created Yahoo client, the clock and a logger carrying the request id. Code receives it as an argument. Nothing lives in module-level state, so any number of serverless instances behave the same, and tests can replace the clock and Yahoo.

### Client

- **Routes.** `/auth` for sign-in and the league view for everything else. The URL holds the selected league, team and scope, and for daily stats the screen (Matchup, Players, League, Report), the Matchup day or week and a picked opponent, so refresh, back and shared links work; the saved preference only chooses where a new visit starts. Under `/leagues/:league/teams/:team`, Matchup is `matchup/today`, `matchup/day/<date>` for any other day (US Eastern), `matchup/week` or `matchup/week/<n>` for an earlier week, each with `?vs=<team>` when the user picked an opponent, which stays as the day or week changes (`matchup/yesterday` from older links still opens yesterday); Players is `players`, Report is `report`, `report/players` or `report/opponent`, and League keeps its scope (`season`, `current` or a week). A new visit opens on Matchup when it is wired; a link to a screen that isn't wired opens the opening screen instead.
- **Data access.** One typed API module makes every request and checks responses against `shared/api`. Hooks (`useMe`, `useLeagues`, `useLeagueScope`, `useRoster`) wrap it; components never fetch. Views derive their data from the team table with `shared/domain` functions inside memoized hooks.
- **Components.** `pages/` compose features; `features/` render one part of the product from prepared data; `ui/` holds the shared primitives. Components contain no fantasy maths.
- **Every data view distinguishes its states:** loading (a skeleton); no leagues; preseason, with no stats yet; unsupported scoring; partial data; each error in the Errors table; and loaded, with an "updated N min ago" label and a refresh button. Nothing incomplete or old is presented as complete and current.
- **One error boundary** at the root shows a recoverable error page with the request id instead of a blank screen.
- **Responsive layout.** One app at every width: the same routes, components and data, laid out by CSS. There are two breakpoints, declared once in the Tailwind theme (`client/src/index.css`, `@theme static` so they are also CSS variables) and used through their variants: `md` (768 px) and `lg` (1100 px). The few choices CSS can't make, such as a sheet or a panel for details, use the one `useBreakpoint` hook, which reads those variables; Tailwind's other default breakpoints are removed, and no other file names a pixel width for them. The header has two lines at every width (FAN-158): the app bar, the same on every screen (league switcher, the screen tabs from `md` with the current one underlined, then theme and Account), and the screen line (the period on the left, freshness on the right). Screen-level items stay off the app bar so the tabs never move between screens. Under `md` is the phone layout (FAN-88): the screen tabs sit in a bar at the bottom. From `md` content is centred and at most 1280 px wide (`max-w-page`), with 32 px sides. From `lg` screens may use the wide desktop layouts. Every screen starts with its controls (FAN-244): rows as wide as the content, controls 38 px high with 10 px corners and 12 px between rows (`control-style.ts`), and on the screens that have one the ⓘ at the right end of the first row, always the same button and dialog (`InfoDialog`). The screen tabs are one component (`ScreenNav`) placed in a header slot and moved by CSS, never a second navigation; nothing detects the device or user agent, so resizing across a breakpoint keeps the URL and state. The header's height is `--app-header-height` (73 px, 94 px from `md`), which sticky blocks below it offset by.
- **Screens at every width (FAN-151 to FAN-154).** Each part of a screen (score card, totals grid, player cards, filters, player row, standings, categories, player details, team details) is one component used at every width; wider layouts rearrange the same components with `md:` and `lg:` grid classes, so labels, columns, sorts and filters exist once. Player details (`PlayerDetails`) and team details (`TeamDetails`) are content that doesn't know its container, shown three ways: a sheet from the bottom on a phone, a drawer from the right (`components/ui/sheet`, `side="right"`) at `md`, and an always-open panel (`DetailsPanel`, a page region with a heading, not a dialog) at `lg`; League shows the team panel and both tables from `md`; from `lg` its three cards (Standings, Categories, team panel) share the width 6/6/4. A picked row's outline is drawn from its last cell, positioned against the row, because a box of the row's own adds an empty column to the table. A panel with nothing picked shows a default (Matchup: the top counted player in the category; Players: the first row; League: my team; Report: the first player), outlines the row it shows and marks it to assistive technology; the default isn't written anywhere, so narrowing to a phone with nothing picked opens no sheet. Every width asks for the same data for the same URL. Browser tests run in a `mobile` (390 px) and a `desktop` (1280 px) project; a test for one width only is tagged `@phone` or `@desktop`, and shared helpers live in `tests/browser/support.ts`.

| State | Owner |
|---|---|
| Data from the API | TanStack Query, with keys from one factory that mirrors the API (`me`, `leagues`, league + scope, roster, and one key per daily-stats dataset). Dataset queries (league + scope, roster and the daily-stats datasets) get their timers from `freshQuery` in the API module; a lint rule keeps timers out of everything else |
| Selected league, team and scope | The URL |
| Sorting, chosen opponent, open panels, daily-stats filters | Local component state |
| Preferences that follow the user | The server, through the API |
| The report's punts, per league and team | The server, through the API (`user_punts`); a choice that could not be saved counts until the screen closes |

### Code quality and design

#### Design approach

**Functional core, thin adapters.** Domain logic is pure functions over plain data. Classes are used for adapters that hold state or connections (the Yahoo client, repositories, the cipher) and are combined by composition. Inheritance is used only for error types.

| Unit | Does | Doesn't |
|---|---|---|
| Route | Maps a URL to middleware and a controller | Contain logic |
| Middleware | Session, request context, access checks, rate limits | Call Yahoo or business logic |
| Controller | Parses input with the endpoint's schema, calls one service, sends the result | Check auth again, build responses by hand, catch errors |
| Service | Runs one use case through injected interfaces | Know about HTTP or Yahoo's format |
| `FantasyDataSource` | Turns Yahoo responses into domain types | Make access decisions or store data |
| Repository | Reads and writes one table, returns domain types | Contain business rules |
| `shared/domain` function | Computes from its arguments | Perform I/O or read the clock |

#### Yahoo integration structure

| Part | Responsibility |
|---|---|
| Token manager | Loads and decrypts the user's tokens once per request, refreshes them with the version check, and saves the result |
| Transport | Sends authenticated HTTP requests to Yahoo through the request policy; knows nothing of fantasy resources |
| Resources | One method per Yahoo call in the calls table; each validates the response with a zod schema |
| Parsers | Pure functions from validated Yahoo responses to domain types, tested against recorded responses |
| `FantasyDataSource` | The interface the rest of the server uses; composes the parts above |

#### Dependency injection

- **One composition root.** The app factory in `server/http` is the only code that reads configuration and constructs implementations. At startup it builds the process-wide pieces: configuration, token cipher, Yahoo transport and logger. Per request, middleware assembles the request context from them.
- **Constructor injection.** Classes receive their collaborators through the constructor, typed as interfaces; functions receive them as arguments. No other module imports configuration, creates its own Yahoo client or storage, or uses a global logger.
- **Required means required.** A dependency is never optional in a signature and then checked at runtime.
- **Plain wiring.** The composition root is ordinary code; no dependency-injection library.

| Interface | Implementation | In tests |
|---|---|---|
| `FantasyDataSource` | Yahoo data source | Replays recorded Yahoo responses |
| `DailyStatsSource` | Yahoo daily-stats resources | Replays recorded Yahoo responses; a fixture source in local, CI and review until the Yahoo source is wired |
| Repositories (connections, leagues, preferences) | Supabase, as the signed-in user | The throwaway database |
| `TokenCipher` | AES-256-GCM | Fixed test key |
| `Clock` | System clock | Fixed clock |
| `Logger` | JSON logger with request id | In-memory logger |

#### Types and errors

- **Strict types.** TypeScript strict mode and no `any`. External data (Yahoo responses, request input, database rows, configuration) enters as `unknown` and crosses into typed code only through a zod schema.
- **Errors carry meaning, not HTTP.** Domain and integration errors are typed errors with a code from `shared/api`; only `server/http` maps codes to HTTP status.
- **No silent defaults.** Missing or malformed Yahoo fields fail validation instead of falling back to guessed values.
- **No swallowed errors.** A `catch` either handles a known case or converts the error to a typed one; it never hides a failure.

#### Clean code

- **Small units.** Functions stay short and single-purpose; files stay focused on one concern. Lint enforces at most 60 lines per function, a cyclomatic complexity of 10 and 400 lines per file.
- **Names say what things are,** in the product's terms (league, scope, team table, category). Server files use kebab-case; React components use PascalCase.
- **No dead code.** No placeholders, commented-out code, unused exports or debug endpoints.
- **Comments explain why,** not what. Every exported function and interface has a one-line doc comment.
- **Logging at boundaries only:** one line per request and one per Yahoo call, never inside loops or parsers.

#### Conventions

- **Formatting** is done by Prettier and checked in CI, so style is never a review topic.
- **Dependencies.** Node 24 and npm 11 are pinned, the lockfile is committed and installs use `npm ci`. Platform APIs come first (the built-in `fetch` rather than an HTTP library), every package has a reason to exist, and unused packages fail CI (knip). Packages only tests and tooling use are devDependencies, so production installs exactly what the app runs.
- **Async.** Every external call has a timeout and an abort signal. The client cancels requests the user has navigated away from, and the server passes cancellation through to Yahoo. Independent calls run in parallel; nothing is fire-and-forget.
- **Time.** The server works in UTC through the injected clock; weeks follow Yahoo's boundaries; the client shows dates in the user's time zone.
- **Numbers.** Stats stay exact until display. Rounding happens only when formatting, with one formatter per kind of stat.
- **Immutability.** Domain data is typed `readonly`; functions return new values instead of changing their inputs.
- **No secrets in the client.** Nothing secret is built into the browser bundle; the client needs no configuration beyond its own origin.

#### Enforcement

- **Lint (ESLint) fails the build** on: the dependency rules, `any`, unhandled promises, unused code, and the size and complexity limits, and code smells (sonarjs: cognitive complexity over 15, identical functions, a string literal repeated three times). Prettier and knip run in the same step.
- **Known vulnerabilities fail the build:** `npm run audit:deps` runs with the static checks: `npm audit --omit=dev --audit-level=high`, so a production dependency with a high or critical advisory blocks the merge, and `npm audit --audit-level=critical`, so a critical advisory in a development tool (the dev server, test runners) blocks it too.
- **Type checking** with `tsc` in strict mode.
- **Coverage thresholds** enforced in CI: 90% of lines in `shared/domain` and `server/fantasy`, 80% overall, and a floor for every file in `client/src` and `server` on its own (80% of lines, 75% of branches, 80% of functions). Files below the floor when it arrived are listed in `tests/coverage-floor.json`; that list only shrinks and the floor only rises (`scripts/coverage-floor.mts` compares with main).
- **Every bug fix** comes with a test that fails without it.

## Testing

### Testing by layer

| Layer | Tests | Against |
|---|---|---|
| `shared/domain` | Every calculation and fantasy rule: ties, zero attempts, missing values, turnovers, unsupported scoring | Hand-built team tables; no I/O |
| `server/fantasy` | Parsing and normalizing, and that the output passes the `shared/api` schemas | Recorded Yahoo responses |
| `server/storage` and access rules | Each user sees and changes only their own rows; token refresh races | The throwaway Supabase database |
| `server/services` and `server/http` | Each route's status codes, error codes and response schema | A stand-in `FantasyDataSource` and the throwaway database |
| `client/` | Components, hooks and every data state; main flows in a browser at phone and desktop widths | Recorded API responses |

### Testing practices

- **Shape.** Most tests are fast unit tests of `shared/domain` and the parsers; fewer route and database tests; a small set of browser flows.
- **Deterministic.** A fixed clock, no real network (an unhandled request fails the test), no state shared between tests and no sleeps.
- **Behaviour, not implementation.** Tests are named for the behaviour they check, go through public interfaces, and build their data with small builder functions.
- **Contracts.** Recorded Yahoo responses must pass the parsers and the `shared/api` schemas, and client tests use responses that pass the same schemas, so server and client can't drift apart.
- **Security.** Cross-user reads and writes, forged league and team keys, a replayed sign-in callback, and account deletion during a token refresh all fail as intended.
- **Failures.** Yahoo timeouts, 429s, 403s, 5xx errors and malformed responses each produce the expected state and error code.
- **Browser.** Playwright runs the main flows against the production build with the Yahoo stand-in, at 390 px and desktop widths, with automated accessibility checks (axe). They run at one fixed moment, a Wednesday afternoon: the server's clock stays there (`LOCAL_FIXED_TIME`, local mode only) and the page's clock starts there, so the fixture league's dates are the same whatever day the tests run. The review environment's browser evidence runs the same way (`review:start -- --test-time`).
- **No flaky tests.** A failing test is never retried automatically, skipped or quarantined; the test or the code is fixed.
- **Before each release,** a load test of 14 simultaneous users against the Yahoo stand-in checks the speed target and the Yahoo call count per view. The daily-stats views read the stand-in through the real Yahoo source (`LOCAL_DAILY_STATS=standin`), which answers any team, date and player list from relabelled recordings, so their calls are counted against [Call budgets](reference/daily-stats-retrieval.md#call-budgets).

## Data and Yahoo integration

### The team table

League's season and weekly category ranks are computed from one table: each team's value in each of the league's categories, keyed by stat id, for one scope. A ratio is exact makes over attempts when Yahoo sends the makes and attempts (so rounding never makes a tie); any other category is Yahoo's own value. A scope is the season, the current week or a past week. The table comes with the league settings (categories, weeks, current week, finished flag) and the teams and managers; the season table also has each team's official W–L–T from Yahoo's standings, and a week's table has that week's matchup pairings. Standings shows the official record for the picked period: Yahoo's standings for Season totals, and for a week each team's category results against its real opponent from that week's pairings. Season all-play and luck need every week's totals, not the season's, so on Season totals the client also reads each week's table so far through the same scope endpoint (`useSeasonWeekTables`, FAN-141): finished weeks are Settled and the week in progress counts as it stands. If any week fails, no week tables are given, so all-play and luck show the dataset's error rather than a partial sum, while the official record still shows.

### Fantasy rules

- **Categories are league settings.** Each league's categories, their display names and directions (higher or lower is better) come from Yahoo's league settings; display-only stats are not scored. Each category says how it is built: a counting stat, or a ratio with the stat on top and the stat on the bottom (makes over attempts, assists over turnovers). Yahoo marks its ratios but not which part is on top, so `server/fantasy` keeps a table for the four NBA ratios (FG%, FT%, 3PT%, A/T). A category whose make-up isn't known is unavailable in views the app combines itself (summing days or players); Yahoo's own totals for it still show and rank. No league is refused over its categories.
- **Player stat lines are keyed by stat id.** A player's day, game or period is a line of Yahoo stat ids to counts, with makes and attempts as separate counts (Yahoo's combined "made/attempted" stat is split); a stat Yahoo didn't send is unknown, never 0. Views the app combines itself (Matchup Week, the per-game averages on Players and the player detail) sum the counts each of the league's categories is built from, then take a ratio as summed top over summed bottom. Matchup and Players read the league's categories from the current week's table, so they follow any number of categories; more than nine are laid out in equal rows (12 as 6 and 6, 10 as 5 and 5) to stay readable at phone width.
- **Category ranks** are competition ranks: equal values share a rank and the next rank is skipped (1, 1, 3). A "lower is better" category (such as turnovers) ranks ascending; the others rank descending.
- **Standings** rank by the official record (win %), never by a sum of category ranks; the roto order (rank sums) is left to a later analytics view.
- **Percentages** are total makes divided by total attempts, never an average of percentages. Zero attempts means the percentage is unavailable.
- **Missing is not zero.** An absent or invalid value is unknown. When a value a calculation needs is unknown, that rank, total or win/loss result is shown as unavailable rather than computed from partial data.
- **Official matchup results** are Yahoo's.
- **All-play** plays every team against every other team in each of the league's categories, from the league's own category list and directions (any number of teams and categories). A category with an unknown value on either side has no result. Season all-play adds up each week's all-play W–L–T (method A): margins never carry over between weeks.
- **Per game** (FAN-171) is all-play with each counting category (`makeup.kind` `counting`) divided by the team's games played that week (completed plus live starting-slot games); ratio categories are unchanged, and turnovers per game still win lower. A team with 0 or unknown games has no counting results that week, never zero. It uses the same skipped weeks as all-play, and the season adds up the weekly per-game all-play (method A). It takes the NBA schedule and streaming out; luck stays measured against plain all-play. Pure functions in `shared/domain/per-game.ts`.
- **Win %** counts a tie as half a win; official, all-play and per-game standings rank by it with competition ranks.
- **Luck** is real wins (official category wins plus half the ties) minus expected wins (all-play win % × categories with an official result). These are pure functions in `shared/domain/all-play.ts`.
- **Skipped weeks** leave intentional sitting out of all-play, luck and that week's category ranks (FAN-170). A team's finished week is skipped when its games played (Yahoo's completed plus live starting-slot games) are under 70% of that week's league median (a cut-off measured on a real league's weeks), taken over the teams whose games are known; a week in progress isn't held to the cut-off, because teams' games fall on different days. Unknown games are not zero: that team's week is skipped too, finished or not. A skipped team gets no all-play, luck or category ranks that week and is left out of everyone else's (its category totals still show); Season totals rank every team on Yahoo's full totals; an opponent that counted keeps its own result. Season all-play adds up only the weeks a team counted, and season luck uses Yahoo's season record minus the team's official result in each finished skipped week (the week in progress isn't in Yahoo's record yet, so it isn't taken off). The official place and W–L–T never change. In a week view Standings show "Skipped" across a skipped team's all-play, per game and luck, and Categories across its ranks, and sort it last by those columns; the team sheet shows Standing and This week instead of luck. The luck box says in words how far a team is from its expected wins, shows both numbers, and names any skipped weeks. These are pure functions in `shared/domain/skipped-weeks.ts`.
- **Pickup ranking** (FAN-225) scores a player per game in every league category against the league's rostered players, in standard deviations; turnovers count as lower is better. A percentage is the makes above what rostered players would make on the same attempts, so it weighs by attempts. Holds and streams are separate rankings; streams are used only in a week without an opponent, where there are no chances to win. A hold's score (`playerScore`) is the mean over the categories that aren't punted and uses nothing about this week; the report scores the user's own players with the same function. A stream's score counts the categories that aren't punted, measures each game from an empty slot rather than from the average rostered player (otherwise more games would lower a below-average player's score), and multiplies by the games that fit an open lineup slot. Every row keeps every category's score, punts included. A player with an unknown counted category, no games played, or unknown or no open-slot games is listed as unranked with the reason, never scored as 0; a category rostered players give no scale for is named and scores nobody. Tied scores share a rank and list by player key, and the order players arrive in never changes the result. The caller supplies the open-slot games and the punts. Pure functions in `shared/domain/pickup-ranking.ts`; the daily report's actions section uses them (FAN-222).
- **Available players** (FAN-247 to FAN-254). [Available players: the math and the evidence](reference/available-players-math.md) is the one reference for the design, formulas, limits, tie breaks, reasons and tests. These are its parts and what they promise each other; all are pure functions in `shared/domain`:
  - **Adds allowance** (`add-allowance.ts`) is the most adds a plan may use this scoring week: a ceiling, not a target. The week's limit, the season's limit and the nights an add could fill are separate terms. Each limit is a number, no limit or unreadable, and an unreadable one makes the allowance unreadable with its reason ([coverage gap](reference/yahoo-api.md#settings)).
  - **Win chances** (`forecastWeek` in `win-forecast.ts`, with `week-projection.ts` and `game-luck.ts`) give each category's two projected finals, gap, swing, chance to win and weight, from one frozen snapshot. The streaming order, the weekly difference, Analytics and `get_daily_report` all use this one forecast. What can't be read leaves a category, or the week, without a forecast and with its reason.
  - **Additions** (`win-additions.ts`) score extra stats on top of the user's team. They never change the forecast. `winsAdded` is the sum of the changes in chance over the unpunted categories.
  - **Streaming order** (`planStreaming` in `streaming-order.ts`, with `stream-nights.ts`, `stream-runs.ts` and `stream-search.ts`) ranks This week: each possible first pickup by the category wins one open roster spot is expected to add through the end of the matchup. The result has the player's own part, the whole plan's gain, chances, counted and unused nights, planned adds and the best gain for each number of adds. It names no drop and no later pickup, and gives a reason when there is no order. The search is bounded and can miss the best legal plan.
  - **Rest of season** is the pickup ranking's hold score above, with equal weights.
- **Trade maths** (FAN-237) compares a proposed trade for both teams, in every league category, and gives no verdict (`shared/domain/trade-evaluation.ts`, used by the agent tool `evaluate_trade`). It runs twice, on season averages and on the last 14 days, never blended. A held player counts for 3 games a week. In an uneven trade the team with fewer players also gets streamers in each free roster spot, 1.2 of them and again 2.1, so an uneven trade is never a plain sum; one streamer is the average game of the 3 best healthy available players, or of as many as qualify, who are named, and without any the result is unknown. Streamers are picked by the pickup ranking's one-game score counting every category, because both teams share them and one team's punts never apply to the other; they need the same number of games as a pickup (season) or recent form (last 14 days). The other team's change is the user's reversed. Each change, times the calendar weeks played, is added to the team's season totals (makes and attempts for a percentage), and all-play counts the rivals beaten before and after, a tie as half, with both teams' totals moved. Every category is returned; a team's punts only leave it out of that team's total. Traded players whose one-game score is below a streamer's are flagged for each team. An unknown number stays unknown with its reason, and the order players are listed in never changes the result.
- **Daily report writing rules** (FAN-223) are one constant, `REPORT_WRITING_RULES` in `server/mcp/report-writing-rules.ts`, which the report tool returns with `my_players`; the other sections only point to it, to stay inside the size limit. So the user's own agent writes the report and nobody pastes a prompt; there is no prompt tool. They fix the section order, the length (conclusions first, per-player detail in tables), the source labels, and what may be stated: the tool's results, what the user said, and sourced findings from the agent's own search. Each rule is one line, because the results step removes line breaks. Raise `REPORT_WRITING_RULES_VERSION` with any wording change.
- **Unusual games** (FAN-229) are a pure rule in `shared/domain/unusual-game.ts`, used only by Analytics. A stat is unusual when it is 1.5 standard deviations or more from the player's average over the last 30 days, and very unusual from 2; with under 6 games in those days, all their games this season count. The usual swing blends the player's own with a typical one for their average (`usual-swing.ts`), because a month is too few games to measure it alone. Percentages are judged by the attempts taken. Tested on all of last season: 30 days predicted the next game as well as the season average early on and better from February.
- **The weekly difference** (`shared/domain/week-diff.ts`, FAN-229) splits the difference so far by each player's 30-day average: games played is what that average would have given so far, and performance is the rest. The final difference is the win chances' projected finals, so it agrees with the order of the available players; games left is what it adds to the difference so far. A final is likely decided when the gap is at least 1.5 swings (FAN-252).
- **Daily report rules** (FAN-220) are pure functions in `shared/domain/report-*.ts`, used by the agent tools `get_daily_report` (FAN-221) and `evaluate_trade` and, through the same section code, the Analytics screen (FAN-229). Each answers yes, no or not checked, with the numbers behind it. A no is always measured: when data that could change the answer is missing, the answer is not checked. Every cut-off and the rules version sit in `report-cutoffs.ts`, with values tested on this season's games (FAN-219, FAN-227); raise the version with any change to a cut-off or a rule.
  - **Normal minutes** are the median of the player's last 10 close games before the date (at least 3). A close game was decided by under 20 points.
  - **Blowout**: a margin of 20 or more, and minutes at least 4 under normal. **Foul trouble**: 5 or more fouls, and minutes at least 4 under normal; it is weak evidence, because Yahoo gives no timing.
  - **Role change**: started after coming off the bench in the previous game played, or the reverse, whatever the minutes were.
  - **Minutes trend**: the last 3 close games were each at least 4 minutes above the median of the close games before them, or each at least 4 below.
  - **Cause**: the blowout, foul trouble and role change checks that matched, or "no verified cause". A role change is a cause only when minutes were at least 4 from normal, more or fewer; with normal minutes unknown it is not checked as a cause (FAN-240). The teammate effect is always not checked here, because the player sections don't read the teammates' game logs; the rotations section does (FAN-227).
  - **Ranked pickups**: at least 4 games this season. This cut-off is a choice, not one FAN-219 tested.
  - **No player calls** (FAN-242, FAN-245): whom to add, drop, sell high or hold are judgements, so no rule makes or ranks them, and none should unless a model does the judging. The report gives the facts and the user's agent decides; two agents may decide differently from the same facts. The drop and sell-high signals, the drop order, the swap comparison (FAN-222, FAN-235) and the trade tool's likely drops were removed for this. What only the sell-high signal carried stays as a number: shooting efficiency (points per shooting attempt, `shooting-efficiency.ts`) for the season and the last 14 days.
  - **Lineup games left** counts a player's games this week that would fit a starting slot, placed day by day with the best one-game score first (`lineup-games.ts`).
- **Open lineup slots** (FAN-222) are the most starting slots left empty on a date once every player of the user's who can play is placed, and the positions that would fill one (`shared/domain/open-slots.ts`). Players tagged out and those in an injured or not-active slot are left out; a player whose game has begun keeps their slot. A starting slot the app doesn't know makes the answer unknown.
- **Seasons and weeks** come from Yahoo's game keys and week boundaries, never from a fixed calendar or week count.

### Yahoo calls

Yahoo data is grouped by how often it changes. Data that changes about once a season is stored; everything else is read live when viewed.

| Data | Changes | Yahoo call | When |
|---|---|---|---|
| The user's leagues and teams | About once a season | `/users;use_login=1/games;game_codes=nba/teams` and `/users;use_login=1/games;game_codes=nba/leagues`, together | At sign-in, when the user refreshes their leagues, and at season rollover; the result is stored |
| League settings | Before the draft, then weekly for the current week | Included in every table call below | With the stats |
| Season table | While NBA games are live or being finalized | `/league/{key};out=settings,standings` | When the season scope is viewed |
| Current week table | While NBA games are live or being finalized | `/league/{key};out=settings,scoreboard` | When the current week is viewed |
| Past week table | Never, once stat corrections settle | `/league/{key};out=settings/scoreboard;week={n}` | When that week is viewed |
| Daily stats | From every 2 minutes during games to once a season | Ten datasets, D1 to D10, in the [retrieval plan](reference/daily-stats-retrieval.md#datasets) | When a daily-stats screen needs them |

- **One call per response.** Settings and stats arrive together, so a response never mixes data from different moments, and the current week and season status come with the stats.
- **Access before Yahoo.** A league that isn't in the user's stored leagues is refused without calling Yahoo.
- **Two calls for the user's leagues.** The teams call has the user's team in each league but no league name or draft state; the leagues call has those but no team. Both are fixed-cost, whatever the number of leagues. A league is finished when Yahoo marks it or its game over, preseason when it hasn't drafted or starts after today in US Eastern time, and active otherwise.

### Yahoo request policy

- **Time limits:** 8 seconds per attempt and 20 seconds for the whole request, inside Vercel's 30-second function limit.
- **Retries:** up to 3 attempts for timeouts, network errors and Yahoo 5xx responses, with exponential backoff from 250 ms. A 429 waits for Yahoo's `Retry-After` when it fits the budget.
- **Outcomes:** a rejected token becomes `YAHOO_RECONNECT_REQUIRED`; a 429 that doesn't fit becomes `YAHOO_RATE_LIMITED`; a Yahoo 400/404 becomes `NOT_FOUND` and every other Yahoo 4xx (403 included — only a 401 proves the grant is dead) becomes `YAHOO_UNAVAILABLE`, mapped once at the shared resources boundary so routes and tools agree, with Yahoo's status kept on the log line (FAN-264); anything else that fails becomes `YAHOO_UNAVAILABLE`.

### Stored data

```mermaid
erDiagram
    AUTH_USERS ||--|| YAHOO_CONNECTIONS : has
    AUTH_USERS ||--o{ USER_LEAGUES : belongs_to
    AUTH_USERS ||--o| USER_PREFERENCES : has
    AUTH_USERS ||--o{ USER_PUNTS : has
```

| Table | Holds |
|---|---|
| `yahoo_connections` | One per user: Yahoo identity (bound to the signed-in Supabase identity), encrypted tokens, expiry, token and key versions |
| `user_leagues` | One per league the user belongs to: league key, the user's team key, season, name, status (preseason, active or finished), when it was last synced. Users can read their rows but write them only through `replace_user_leagues`, with the leagues the server just read from Yahoo, because a stored league is what lets a request use that league key |
| `user_preferences` | Selected league, team and display choices |
| `user_punts` | One per league and team the user chose punts for: the punted categories' Yahoo stat ids. No row means they never chose, an empty list that they punt nothing. Users write only rows for a stored league of theirs. Every read goes through `read_saved_punts(league_key, team_key)`, which answers a live session, browser or agent, with the caller's own row in a stored league of theirs and refuses anything else with an error, never null (FAN-241). Agent tokens can't read the table or save punts |
| `projection_checks` | The owner's scheduled Basketball Monster checks: time, outcome, size, duration and the snapshot it matched ([projection snapshots](#projection-snapshots)) |
| `projection_snapshots` | The owner's Basketball Monster daily file, gzipped, saved only when its SHA-256 changed: fetch time, hash, header line, row count |
| `feature_access` | One per person per feature they may use ([feature access](#feature-access)): feature, source (`admin`), start, end (none = no end), who granted it and when, an optional note |
| `app_admins` | The accounts the admin functions accept; written only by the [admin runbook](runbooks/admin-access.md) |
| `admin_activity` | Append-only log of every admin change: time, admin, action (grant, change end, revoke), person, feature, end date; an account's id becomes null when it is deleted |
| `agent_tokens` | Only if the personal-token fallback is built, one per token: its name, SHA-256 hash, created, last used and expiry |

Agent OAuth grants and sessions are Supabase Auth's own records, not app tables (grants are `auth.oauth_consents`).

The three feature-access tables have no access rules at all, so no Data API role reads or writes them; only their database functions do. They hold account ids and dates, never names or emails: the admin functions read those live from the account.

- Stats, standings, scoreboards and rosters are never stored on the server. The one stored third-party data is the owner's own Basketball Monster history (FAN-191), for personal use. No raw Yahoo payloads and no other managers' personal details are kept. The whole league is under 100 rows.
- Deleting an account deletes every row the user owns.
- Every table has per-user access rules, or none at all where only database functions may touch it, tested in CI. Token writes go through database functions that enforce the version check.
- All schema changes are migrations in git, backward compatible with the running app, and tested in CI against a throwaway database.

### Caching

- **Browser:** TanStack Query holds each dataset as long as the freshness policy says it stays fresh, so moving between views and weeks doesn't call Yahoo again. A refresh button fetches again. Each response carries its fetch time, shown as "updated N min ago". Daily-stats datasets follow one [freshness policy](reference/daily-stats-retrieval.md#freshness-policy) in `shared/domain`: four classes (Live, 2 minutes and polled only while a shown game is live; Recent, 10 minutes; Daily, 6 hours; Settled, the whole visit), applied by the query-key factory so no screen sets its own timer. The policy also times the team table (current week and season Live, earlier weeks Settled) and rosters (Recent). Nothing from Yahoo is written to browser storage.
- **Server:** none.
- **CDN:** caches only the built static assets, never `/api`.

### Expected load

| Visit | Yahoo calls |
|---|---|
| Open rankings, or switch to a week not yet viewed | 1 |
| A scope already viewed this session | 0 |
| Matchup Today, first visit | 7 |
| Matchup Week, first visit on the last day of the week | 16, in 6 API requests |
| Players, first page / each further page | 4 to 8 / 2 (3 on Last 7 or Last 30, which also read the page's season totals), plus up to 7 more list pages when NBA team, schedule or games-left filters leave the page short (FAN-166) |
| League Season totals (all-play and luck), first visit | Weeks so far + 1 (about 20 in a full season) |
| League team popover, first / later | 4 / 3 |
| Live Matchup while a shown game is in progress | About 3 a minute |
| Report, My players or Opponent | 13 or 14 (measured, FAN-221) |
| Analytics | Daily recap: about 14 for each of the two teams. Weekly outlook: about 3 for every 25 available players, so 70 to 90 (an estimate), up to 9 seconds, and again after changing punts |

With 14 users, a typical day is about 3,000 calls for the shared Yahoo app, and a game night with everyone watching live for 3 hours about 8,100, at most about 2,500 in one hour. The [call budgets](reference/daily-stats-retrieval.md#call-budgets) show how each figure is reached.

### Daily stats

The Matchup, Players and League screens follow the same shape as the rankings: the server checks access, makes the Yahoo calls, validates and normalizes, and returns domain data; the client computes every view with `shared/domain` functions. The [retrieval plan](reference/daily-stats-retrieval.md) holds the per-dataset calls, freshness and budgets.

```mermaid
flowchart LR
    subgraph Client["client/"]
        MS["Matchup"]
        PS["Players"]
        LS["League"]
        H["Hooks + API module<br>TanStack Query keys,<br>live polling"]
    end
    subgraph Shared["shared/"]
        DOM["domain<br>counted totals, averages,<br>game state, ranks"]
        CON["api<br>zod contracts,<br>capabilities"]
    end
    subgraph Server["server/"]
        R["http<br>routes, access checks"]
        SV["services<br>one per endpoint"]
        DSS["fantasy: DailyStatsSource<br>resources, parsers,<br>25-key batching"]
        PJ["fantasy: ProjectionSource<br>interface only, not wired"]
    end
    Y["Yahoo Fantasy API<br>user's OAuth token"]
    MS & PS & LS --> H
    MS & PS & LS --> DOM
    H --> CON
    H -->|"/api"| R
    R --> SV --> DSS --> Y
    SV -.-> PJ
    DSS --> DOM
    CON --> DOM
```

- **Datasets, not views.** Each endpoint returns one Yahoo dataset in domain form: a team's roster and stats for one date, game logs for up to 25 players per Yahoo call, period totals for a list of players, a page of the player list, the league's NBA schedule, a team's transactions, the draft results, the scoring weeks. Screens combine them in the browser, so one dataset serves every screen that needs it.
- **`DailyStatsSource`** in `server/fantasy` is the only code that knows these Yahoo shapes. Its resources batch player keys by 25, memoize identical calls within a request, and turn Yahoo's values into the tagged stat values below.
- **Missing is not zero, in five ways.** A stat value is a number, no game (Yahoo `-`), did not play (GP 0, or without GP nothing but zeros on a team game day and no minutes above zero; date stats for a roster send neither GP nor minutes, so there the game log's minutes decide when it is read, and the Matchup Week view, which reads no game logs, shows a short appearance with no stats as a game sat out, with the same totals and games) (FAN-234), not yet played (`""`, or `-` in date stats when the game log has that date's game scheduled or live) or unavailable. Each shows differently and none counts as 0.
- **Counted totals** are the sum of a player's starting-slot days (Yahoo's `is_starting_position`), recomputing FG% and FT% from summed makes and attempts. They reconcile exactly with Yahoo's daily and weekly team totals (FAN-91).
- **Freshness is central.** One policy in `shared/domain` puts each dataset in a class (Live, Recent, Daily, Settled) and returns its fresh time and poll interval; the query-key factory applies it, and one shared label shows each section's age. One "games live now" signal from the game logs turns polling on and off for every Live dataset (2 minutes, tab visible), and `YAHOO_RATE_LIMITED` doubles the interval. The server only stamps fetch times.
- **Partial data.** Each dataset loads and fails on its own; a failed section keeps what it showed, labelled with its age, and offers a retry.
- **Only the OAuth token.** No Yahoo website routes or cookies. Injury status and notes are today's values and are never shown against a past date.
- **Projections slot.** `ProjectionSource` is an interface with no implementation. `GET /api/me` lists the wired features as separate switches (`matchupAndLeague`, `players`, `projections`; projections `false`), and the client offers Next 7 projected only when it is true. Turning it on is its own ticket after FAN-94.
- **Static first.** The `shared/api` contracts are the boundary between screens and Yahoo. A fixture `DailyStatsSource`, wired only in local, CI and review like the Yahoo stand-in, lets the screens be finished before any Yahoo adapter; production shows a daily-stats screen through the same feature list only once every dataset it reads is connected to Yahoo. Matchup and League are on in production (FAN-116), and Players too (FAN-119).

## API

| Endpoint | Returns |
|---|---|
| `GET /api/auth/yahoo`, `GET /api/auth/callback`, `POST /api/auth/logout` | Sign-in and sign-out |
| `GET /api/me` | The user, whether their Yahoo connection works, their preferences, which features the server has wired (daily stats, projections), and whether they are the admin (`isAdmin`, from `is_app_admin()`) |
| `DELETE /api/me` | Revokes the Yahoo grant, deletes the account and everything stored for it, and ends the session ("Delete my data" in Account) |
| `GET /api/leagues` | The user's leagues and teams, optionally refreshed from Yahoo |
| `PUT /api/me/preferences` | Saves the selected league, team and display choices |
| `GET /api/leagues/:key/:scope` | The team table for `season`, `current` or a week number, with settings, teams, matchup pairings and fetch time |
| `GET /api/leagues/:key/teams/:team/days/:date` | One team's roster on a date, each player's slot and stats that date |
| `GET /api/leagues/:key/teams/:team/days?from=&to=` | The same for each date of a range of at most 14, in one request; the Week view reads the days before today through it |
| `GET /api/leagues/:key/games?players=` | Game logs for the listed players: date, opponent, home or away, tip-off, live or final state, minutes and the player's line in each game |
| `GET /api/leagues/:key/player-stats/:period?players=` | Season, last-7-day or last-30-day totals with GP and makes and attempts |
| `GET /api/leagues/:key/players` | One page of 25 owned, available or waiver players, with ownership, rostered % and trend, and Yahoo's rank for the sort; optional position, search and sort |
| `GET /api/leagues/:key/schedule` | Every NBA team's games from yesterday (US Eastern) to about 8 days ahead |
| `GET /api/leagues/:key/teams/:team/transactions` | One team's successful adds, drops and trades |
| `GET`, `PUT /api/leagues/:key/teams/:team/punts` | The punts the user saved for that team, as stat ids: `null` when they never chose, an empty list when they punt nothing |
| `GET /api/leagues/:key/teams/:team/report/:section?punts=` | One section of the [daily report](#daily-report) for that team: `my_players`, `opponent_players` or `actions`; punts are stat ids. The status says why when there is no report |
| `GET /api/leagues/:key/draft` | Draft results |
| `GET /api/leagues/:key/weeks` | The season's scoring weeks |
| `GET /api/oauth/authorizations/:id`, `POST /api/oauth/authorizations/:id` | The consent page's agent details and the user's Allow or Deny |
| `GET /api/me/agents`, `DELETE /api/me/agents/:clientId` | The user's connected agents, and disconnecting one |
| `GET /api/admin/people?league=`, `POST /api/admin/access`, `PATCH /api/admin/access/:userId`, `DELETE /api/admin/access/:userId?feature=`, `GET /api/admin/activity` | The [admin console](#feature-access); `NOT_FOUND` to anyone but the admin |
| `POST /mcp`, `GET /.well-known/oauth-protected-resource/mcp` | The [agent connector](#agent-connector), for agents only |
| `GET /api/health` | Deployment health |

- **Contracts.** Each endpoint has one zod schema in `shared/api` for its input and its output, checked by the server and by the client's API module.
- **Surface.** Only these endpoints exist.
- **Limits.** Each user may make 60 data requests a minute, refresh their league list from Yahoo once a minute, and make 30 consent and Agents-list requests a minute (each calls Supabase Auth); beyond that the API returns `RATE_LIMITED` with `Retry-After`. These are counted per serverless instance. In front of them, one Vercel firewall rule allows each client IP 300 requests a minute to `/api/*` and `/mcp`, counted across all instances, and answers `429` beyond that; it is the only limit on `/mcp` before sign-in ([firewall runbook](runbooks/firewall.md)).
- **Logs.** Structured JSON with a request id on every line, including each request's Yahoo call count, duration and rate-limit errors. Logs never contain tokens or Yahoo response bodies.

### HTTP conventions

- **Methods mean what they say.** `GET` only reads; `PUT` and `DELETE` change state and can be repeated safely.
- **Same-origin writes.** Requests that change state are rejected unless their `Origin` header is the app's own origin. Together with SameSite=Lax cookies, this blocks cross-site request forgery.
- **JSON in and out.** Every error body is `{ code, message, requestId }`.
- **Request ids.** The server assigns one to each request, returns it in `X-Request-Id`, and logs it.
- **No API versions.** The client and API ship together. Each response carries the build id; when it differs from the client's own, the client reloads after the current action, so an old tab never keeps talking to a newer API.
- **Health.** `GET /api/health` returns status and the deployed commit without touching the database or Yahoo, so checking it never wakes the database or spends Yahoo quota. The smoke check uses the commit to confirm the right build is live.

### Request flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant F as Express function
    participant DB as Postgres
    participant Y as Yahoo
    B->>F: GET /api/leagues/:key/:scope
    F->>F: Check session, build request context
    F->>DB: Read user_leagues row
    alt Not the user's league
        F-->>B: 403 FORBIDDEN
    else Member
        F->>Y: One call: settings + standings or scoreboard
        Y-->>F: Response
        F->>F: Validate and normalize
        F-->>B: Team table + fetch time
        B->>B: Compute category ranks
    end
```

### Errors

One set of codes in `shared/api`, turned into HTTP responses in one place on the server and into screens in one place on the client. Errors are classified by whose fault they are: client input refused by its schema is `VALIDATION_ERROR`; our own response or an upstream (Yahoo, database) payload failing its schema is `INTERNAL_ERROR`, logged with the failing paths (FAN-265).

| Code | HTTP | The user sees |
|---|---|---|
| `UNAUTHORIZED` | 401 | The sign-in page |
| `YAHOO_RECONNECT_REQUIRED` | 401 | A "Sign in with Yahoo again" prompt |
| `FORBIDDEN` | 403 | The league picker |
| `VALIDATION_ERROR` | 400 | A generic error |
| `RATE_LIMITED`, `YAHOO_RATE_LIMITED` | 429 | "Too many refreshes, try again in a minute" |
| `YAHOO_UNAVAILABLE` | 503 | "Yahoo isn't responding" with a retry button; data already on screen stays |
| `AUTH_UNAVAILABLE` | 503 | "Sign-in isn't working right now" with a retry button and the code, server message and reference id behind a collapsed "See more"; never the sign-in page, because the session may be fine. The same state covers `/`, `/admin` and the consent page, where it adds "Nothing was approved" and never restarts Yahoo sign-in (FAN-272) |
| `INTERNAL_ERROR` | 500 | A generic error with the request id |

## Agent connector

Each Pikachu user can connect their own AI agents (Claude, Meta Muse, ChatGPT or any other MCP client) to Pikachu and ask about their leagues (FAN-172; built in FAN-173 and FAN-174). Pikachu runs no AI of its own: the agent is the user's, and Pikachu is a read-only **MCP server** over the same services the screens use. Nothing about the server's shape changes: one Express function, no stored Yahoo data, no background jobs.

**What the user does,** once per agent: paste the setup prompt from Account → Agents into the agent, which adds Pikachu itself or says where to add it, open the sign-in link the agent gives **in their own browser**, and tap Allow. Yahoo sign-in appears only if that browser isn't signed in to Pikachu. The agent never signs in to Yahoo, so nothing depends on a browser on the agent's own machine: Pikachu already holds and renews the user's Yahoo connection.

```mermaid
sequenceDiagram
    participant A as User's agent
    participant F as Pikachu /mcp
    participant SA as Supabase Auth<br>OAuth 2.1 server
    participant B as Browser
    participant DB as Postgres
    participant Y as Yahoo
    A->>F: POST /mcp (no token)
    F-->>A: 401, WWW-Authenticate: resource_metadata
    A->>F: GET /.well-known/oauth-protected-resource/mcp
    A->>SA: Authorization-server metadata, register client, authorize (PKCE)
    SA-->>B: Redirect to Pikachu /oauth/consent
    B->>F: Sign in with Yahoo if needed, then approve
    SA-->>A: Authorization code, then access + refresh token
    A->>F: POST /mcp tools/call, Bearer token
    F->>DB: load_request_access (as the user)
    F->>Y: The same calls the screens make
    F-->>A: Tool result + fetch time
```

### Endpoint and transport

- **URL:** `https://<app origin>/mcp`, served by the existing Express function (a Vercel rewrite sends `/mcp` and `/.well-known/oauth-protected-resource/mcp` to it). The Account menu shows this URL.
- **Transport:** MCP Streamable HTTP, **stateless**: every `POST /mcp` is one JSON-RPC request answered with one JSON response, with no MCP session id, no server-sent stream and no state between requests, so any instance can serve any call. `GET` and `DELETE /mcp` return 405. Built with the official MCP TypeScript SDK; no other MCP framework. It speaks the initialization-based revisions up to 2025-11-25. A client on the stateless 2026-07-28 revision (Claude) gets a 400 `Unsupported protocol version` on its first request and falls back to `initialize`, as that revision's backward-compatibility rules say; serving 2026-07-28 natively needs the SDK's v2 packages.
- **Capabilities:** tools only. No resources, prompts, sampling or elicitation.
- **Requests:** bearer token in `Authorization` only; cookies on `/mcp` are ignored, so a browser session can never call a tool and cross-site request forgery doesn't apply. A request carrying an `Origin` header other than the app's own is refused (the MCP guard against DNS rebinding); agents' servers send none.
- **Code:** `server/mcp` holds the MCP handler and one file per tool. It may import `server/services`, `shared/` and the request-context middleware, like `server/http` controllers; it never imports `server/fantasy` or `server/storage` directly.
- **Shared parts** (FAN-225). What more than one tool reads or works out sits beside the tools in `server/mcp`, not inside one of them: a week's opponent, score and games left (`matchup-summary.ts`), the player pool, one filled page or read to its end, always with the most Yahoo pages passed in (`player-pool.ts`), each NBA team's games left (`team-schedules.ts`), game logs read once and then used for any date (`game-logs.ts`) and period totals (`period-totals.ts`). Adds used and left are `addUsage` in `shared/domain`. A new tool uses these; it doesn't copy from another tool.
- **One source per call.** A tool call has one daily-stats source, so parts of a tool that need the same Yahoo page ask for it once.

### Agent sign-in

**Chosen: Supabase Auth's OAuth 2.1 server**, with Pikachu as the protected resource. It meets what the MCP authorization spec asks of a server:

| MCP requirement | How Pikachu meets it |
|---|---|
| Protected-resource metadata (RFC 9728) and a `WWW-Authenticate` challenge on 401 | Pikachu serves `/.well-known/oauth-protected-resource/mcp`: `resource` is the `/mcp` URL, `authorization_servers` is the project's `…/auth/v1`, bearer in header only |
| Authorization-server metadata (RFC 8414) | Supabase serves it at `/.well-known/oauth-authorization-server/auth/v1` |
| Authorization code with PKCE (S256) | Supabase; the only grants are authorization code and refresh token |
| Client registration | Supabase dynamic client registration, turned on (Claude and Muse register themselves) |
| Consent by the user | Pikachu's `/oauth/consent` page (below) |
| Token validation | The same local `getClaims` signature check as browser requests, plus the rules below |

Why: users already have a Supabase account through Yahoo sign-in, so agents sign in as that user with **no new Yahoo app, keys or second account store**; tokens are Supabase JWTs whose `session_id` is a real `auth.sessions` row, so the existing per-request session check and access rules apply unchanged; refresh rotation, expiry (one hour) and revocation are Supabase's. Not chosen: our own OAuth server (the most security-sensitive code to own, for no gain) and a third-party broker such as Auth0 or Stytch (a new third party holding sign-ins, against principle 7).

- **Consent page.** Supabase sends the user to `/oauth/consent?authorization_id=…` on the app origin (Supabase Auth's Site URL with `authorization_url_path = "/oauth/consent"`). If there is no browser session, the page starts Yahoo sign-in and returns to itself (`/api/auth/yahoo?next=…`; the server keeps the return path in a ten-minute HttpOnly cookie and accepts only `/oauth/consent?authorization_id=…`, so it can't be turned into an open redirect). It is headed with Pikachu's name and icon and shows which Yahoo account is signed in, the agent's registered name and redirect host, says the agent will be able to **read** the user's leagues, teams, players and stats and nothing else, and offers Allow and Deny. The browser never sees a token: the page calls `GET /api/oauth/authorizations/:id` and `POST /api/oauth/authorizations/:id` (`{ decision: "approve" | "deny" }`, same-origin check as every write), and the server calls Supabase's `getAuthorizationDetails` and `approveAuthorization` or `denyAuthorization` as the signed-in user, returning the redirect.
- **Agent tokens are told apart by `client_id`.** Supabase adds a `client_id` claim to every OAuth-issued token and none to browser sessions. `/mcp` accepts only tokens that have one; the browser routes refuse any token that has one, so a leaked agent token can't be put in a cookie to drive the app or call Delete my data.
- **Read-only in the database too.** An OAuth token otherwise has a browser session's rights in Supabase's Data API. So every table policy, and every database function except `load_request_access`, `rotate_yahoo_tokens`, `read_saved_punts` and the [projection history reads](#projection-snapshots), adds `(auth.jwt() ->> 'client_id') is null`. An agent token taken straight to the Data API reads and writes nothing, and the only write it can cause is Pikachu's own Yahoo token refresh. `rotate_yahoo_tokens` therefore runs with the owner's rights, still only for the caller's own row and only while the caller's session is live (so a disconnected agent's unexpired token can't overwrite stored tokens), and the server's later reads of league ownership and Yahoo tokens go through `load_request_access` too, never a table. Access-rule tests in `supabase/tests` prove it for every table and function, and fail if a new policy or callable function doesn't name `client_id`. An agent token can still call those functions straight through the Data API, as Pikachu's /mcp does, and gets only its own user's saved punts, encrypted tokens (useless without the server's key) or a refresh that version check limits; accepted, because moving them out of the Data API would need the admin key (FAN-178 L2).
- **Audience.** Supabase issues `aud: authenticated`, not an audience bound to `/mcp` (RFC 8707). That is accepted: this Supabase project is the only other service that takes these tokens, and the rule above leaves an agent token nothing there. FAN-173 checked: Supabase ignores the `resource` parameter (the token's `aud` stays `authenticated`), so `/mcp` checks no audience.
- **Lifetime.** A grant lasts until the user revokes it or deletes their data. Sign-out ends only the browser session (`scope: "local"`), so it doesn't disconnect agents.

**Personal-token fallback, not built yet.** Built in its own ticket only if FAN-176 shows Muse doesn't work well with the sign-in link (see [Decisions](#decisions)):

- Created in the Agents section with a name; `pkb_` followed by 32 random bytes in base64url, shown once and stored only as its SHA-256 hash in `agent_tokens` (owner, name, hash, created, last used, expires after 180 days).
- The server holds no admin key, so it can't make a session for the token's owner. Instead two database functions keyed by the token hash, callable without a session, do exactly what the session path does: `load_agent_token_access(token_hash, league_key)` returns the owner and the same read-ahead as `load_request_access` (and stamps last used), and `rotate_agent_token_yahoo_tokens(token_hash, …)` saves a refresh with the same version check. A revoked, expired or unknown hash gets nothing back. Nothing else is reachable with a personal token.
- Sent as `Authorization: Bearer pkb_…`; `/mcp` tells it from a JWT by the prefix.

### Agents in the Account menu

The Account menu gains **Agents**, above Sign out, opening a sheet on a phone and a dialog from `md` (the existing menu and dialog components):

- **Connect:** one setup prompt with a copy icon in its top right corner (FAN-180). It gives the agent the server URL and tells it to add the connector itself or, if it can't, to say where in its settings the user should; and to hand the sign-in link to the user, not open it. A collapsed **Advanced setup** keeps the URL with its own copy button and the steps by hand. The steps are the same as in the [connect runbook](runbooks/connect-agents.md), which has the per-agent detail; the app doesn't link to it, because users needn't read the repository.
- **Connected agents:** each OAuth grant with the agent's name and when it was allowed, from `GET /api/me/agents` (Supabase `getUserGrants`), and a **Disconnect** button (`DELETE /api/me/agents/:clientId`, Supabase `revokeGrant`). Disconnecting ends every session and refresh token for that agent, so its next call gets 401.
- **Personal tokens** (only if the fallback is built): name, created, last used, expiry; **Create token** shows the token once with a copy button; **Revoke** makes its next call fail with 401.
- **Delete my data** also ends every agent grant (deleting the Supabase user removes its sessions and grants) and every personal token (cascading deletes).

### Isolation

An agent sees exactly what its user's browser sees, checked the same way. Fantasy data is not secret among a league's managers, who see each other's teams on Yahoo anyway, so there is no second access layer for it; the care goes into what is private: agent tokens and stored Yahoo tokens.

- Every tool that takes a `leagueKey` runs `load_request_access` (or `load_agent_token_access`) with it before any Yahoo call, exactly like a browser request: a league not in the user's stored leagues is `FORBIDDEN` without calling Yahoo. A team key must belong to that league. The user's own Yahoo token then decides what Yahoo returns.
- Tools call the same services, `FantasyDataSource` and `DailyStatsSource` as the routes: no second Yahoo client, no stored or shared results between users.
- No admin key, as everywhere on the server.

### Feature access

The agent connector is invite-only (FAN-208): a person can use it only while the owner has granted it to their Pikachu account. Built in three steps: the tables and admin functions (FAN-209), the admin console (FAN-210), then the check at `/mcp`, the consent page and the Account menu (FAN-211).

- **A grant** is a `feature_access` row: one account, one feature (`agent_connector` only; Basketball Monster tools stay owner-only), a start and an optional end (the console defaults to 2027-04-30). Granting again updates the end and note. Revoking deletes the row. Only accounts that have signed in can be granted; there are no invite links.
- **The check** reads `features` from `load_request_access`, the call every request already makes: the caller's own features that have started and not ended. It reaches the request context as `features`. Revoking or expiry takes effect on the next call; nothing is cached and no job runs at expiry. Where it applies (FAN-211):
  - `/mcp`: without `agent_connector`, `tools/list` answers as usual (so the agent can tell the person why) and every `tools/call`, the owner's Basketball Monster tools included, returns one tool error, `FORBIDDEN` with "Pikachu's agent tools are invite-only, and this Yahoo account doesn't have access. Ask the person who invited you to Pikachu.", before the tool runs or counts against the call limit. Not a 401, which would send the agent to sign in again.
  - The consent page: a signed-in person without it sees "Agent access is invite-only", their Yahoo name and **Close**, which denies the sign-in, so no grant is made. The server refuses `approve` without it (`FORBIDDEN`) whatever the page sends; `deny` always goes through.
  - `GET /api/me` returns `access` (the granted features right now; `features` already names the server's wired screens). The Account menu shows **Agents** with access, or without it while agents are still connected (it reads the agent list only for people without access), so they can disconnect them; without access the window offers only Disconnect, not the setup prompt.
  - The browser screens (Matchup, Players, League) don't check it.
- **Admin functions**, all `security definer` with an empty `search_path`, callable only by signed-in users, each starting with `require_app_admin()` (raises `42501` unless the session is live, the token has no `client_id` and the caller is in `app_admins`): `admin_list_people()` (every account with its profile name, email, sign-up date, grants, connected agents from `auth.oauth_consents` and stored leagues with the person's team in each), `admin_grant_access(feature, user_ids, ends_at, note)` (1 to 30 accounts), `admin_change_access_end(feature, user_id, ends_at)`, `admin_revoke_access(feature, user_id)` (never the caller's own) and `admin_list_activity(limit)` (at most 100). Each change writes exactly one `admin_activity` row per account in the same transaction; a trigger refuses any other change to that log.
- **The admin** is one account, added by the [admin runbook](runbooks/admin-access.md). The admin's own grant comes from the runbook too. `is_app_admin()` answers the same three conditions as the guard as a yes or no for the caller only, so `GET /api/me` can say `isAdmin` and the Account menu shows **Admin** only to the admin.
- **The console** (FAN-210) is `/admin` (People) and `/admin/activity`, in the app shell; to anyone else the page is the not-found page and its API answers `NOT_FOUND`. Its routes are browser sessions only, writes pass the same-origin check, and they share the 30-a-minute settings limiter with the Agents list; each calls one admin function as the signed-in user, and the function's refusal (`42501`) becomes `NOT_FOUND`, `22023` `VALIDATION_ERROR` and `P0002` `NOT_FOUND`. `admin_list_people()` returns each account's stored leagues with its team (`leagues`, league and team keys only). People lists everyone, filtered by All or Has access (one segmented bar; Howard dropped an "Agent, no access" filter: he grants those people instead); the league picker (the admin's own leagues only, checked like any league route) keeps the people in that league and reads its teams live from Yahoo with the admin's token to show each one's manager nickname, storing nothing. Ticking (not people with access now, at most 30) and **Grant agent tools** opens the grant sheet: end of season (2027-04-30, the end of that US Eastern day), a picked date or no end, and an optional note. Per person: change the end date, or revoke with a confirm; never the admin's own grant, which stays with the runbook. Activity shows the last 100 actions, a grant to several people at once on one line, and a deleted account's actions as "Deleted account". Status in the console is by end date alone (Active until it, Ended after it): the console's grants start when made, by the database's clock. Locally, seeded Manager B is the admin.
- **Delete my data** removes the person's grant (cascade) and nulls their id in the log.

### Tools

Every tool but one is read-only (`readOnlyHint: true`); the owner's `check_basketball_monster_projections` saves a copy of their own projections file and is marked `readOnlyHint: false` (see [Projection snapshots](#projection-snapshots)). Every tool validates its input with zod. Every result is JSON with `fetchedAt` (ISO time), `source` (`"Yahoo Fantasy"`) and, where it has stats, the league's own categories by stat id and name; a missing value is `null` with a `reason` (`no-game`, `did-not-play`, `not-yet-played`, `unavailable`), never 0. The views are computed on the server with the same `shared/domain` functions the screens use, because an agent can't run them. Each description tells the agent the rules: games left count starting slots only, ratio categories are makes over attempts, ranks are competition ranks (ties share a rank), days are US Eastern, and every result carries `fetchedAt` (the oldest Yahoo read in it) and `source`.

| Tool | Input | Output |
|---|---|---|
| `list_leagues` | none | The user's leagues: `leagueKey`, name, season, status (preseason, active, finished), the user's `teamKey`, and for each league not finished its team name and scoring categories (null for finished ones, which would cost a Yahoo call each) |
| `get_matchup` | `leagueKey`, optional `teamKey` (default the user's), optional `week` (a scoring week, past or future; default this week), `day`: `today`, `yesterday` or `week` | Both teams' names, counted category totals and who leads each (in a finished week, who won it), the score, `result` (Yahoo's official win, loss or tie from the team's side; null until decided and always null before the week starts), `status` (`finished`, `in-progress`, `not-started`), games played and left, and for this week only, per player: slot, counted line, game state (scheduled with tip-off, live, final). Another week has `players` and `day` null. A future week gives the opponent with no totals; a week Yahoo hasn't paired the team in (a bye, or a playoff week not yet set; Yahoo then sends no teams at all) gives the team's name with opponent and matchup null. This week is read first, so a week outside the season is a `VALIDATION_ERROR` before Yahoo is asked for it (Yahoo fails such a week rather than saying it has none) (FAN-186) |
| `get_schedule` | `leagueKey`, optional `teamKey` (default the user's) | The team and, for every scoring week from the first to the last: week number, first and last date (Yahoo's game weeks by number, as the Matchup screen dates a week; null when Yahoo lists none), `status`, opponent (`teamKey` and name; null with no pairing), and once the week has started the category score (`compareCategories`) and `result`. Read live 2026-12-28: Yahoo's scoreboard for a future regular-season week already holds its pairings; a playoff week not yet set holds none. One scoreboard read per week, in parallel, like the season standings; `weekStatus`, `weekOutcome` and `allSeasonWeeks` are in `shared/domain/season-schedule.ts` (FAN-186) |
| `get_roster` | `leagueKey`, optional `teamKey`, optional `date` (default today; any past date of the season gives that day's lineup) | Each player's `playerKey`, name, NBA team, `eligiblePositions` (Yahoo's eligible positions), `selectedPosition` (the one slot that date, Yahoo's `selected_position`), `starting` (the slot counts; the starting lineup is these players, so there is no separate lineup tool), injury status (today only, left out on other dates), that date's line and game state |
| `search_players` | `leagueKey`, `status`: `available`, `waivers` or `owned`; optional `position`, `nbaTeam`, `search`, `minGamesLeft`, `playsTonight`, `playsTomorrow`, `freeAgentsOnly` (no waiver players; needs `available`), `healthyOnly` (no injury designation today), `period` (`season`, `last7`, `last14`, `last30`, all ending yesterday; `last14` is summed from the game log, FAN-185), `rankPeriod` (`season`, `last7` or `last30`: whose Yahoo rank orders the whole pool, sent as `sort=AR` with `sort_type=lastweek|lastmonth` for the recent ones, FAN-213; `yahooRank` stays the season rank), `sort` (a category stat id, which reorders only the returned page, not the pool, or `rank`, Yahoo's rank for `rankPeriod`), `page` (the `nextPage` of the previous call) | Up to 25 players with `playerKey`, name, NBA team, `eligiblePositions`, owner, rostered % and trend, Yahoo rank, games played, minutes per game and per-game averages for the period (minutes are null with `did-not-play` when no game was played), `periodDates` (the first and last date `last14` covers; null for Yahoo's own periods, which come with no dates), games left this scoring week; `nextPage` when there are more, null when nothing more can match. Same paging as the Players screen, at most 8 Yahoo pages per call. When no NBA team's schedule fits the schedule filters this scoring week (the screen's rule, `noTeamFits` in `shared/domain/schedule-filter.ts`), it reads no player page and returns no players, `nextPage: null` and `noneCanMatch`, one line on why. A name that finds nobody outside `owned` comes back with a `hint` to search `owned` too, because the name alone doesn't say whether a team has the player. `available` is free agents and waiver players, injured ones included; `freeAgentsOnly` and `healthyOnly` drop rows by `owner.kind` and `injury` and fill the page from Yahoo's next pages like the schedule filters. Yahoo gives no total count, so the result has none |
| `get_player_games` | `leagueKey`, `playerKeys` (1 to 25, distinct, from this league's season), optional `from` (a US Eastern date: only games on or after it) | Per player, `playerKey`, name, NBA team and their finished games, oldest first: date, opponent, home or away, result and score (the player's team first), `minutes` (null with `did-not-play` for a game sat out) and the line in the league's categories. Yahoo's game log reaches back about two months, not always to the season's first game: read on 2026-12-28 it started on 2026-10-28, eight days after opening night (the D3 recording read 2026-11-10 still started on opening night). That covers `last14` and `last30`. Games still to come are left to `get_nba_schedule` |
| `get_standings` | `leagueKey`, `scope`: `season`, `current` or a week number (that week alone, past weeks included) | Per team: the manager's Yahoo nickname (`managerName`, the first manager's; null when Yahoo masks it as `--hidden--` or sends none, FAN-207), official place and W–L–T, all-play record and place, per-game place, luck, category totals and ranks; skipped weeks marked as on the League screen |
| `get_nba_schedule` | `leagueKey`, optional `from` and `to` (within yesterday to about 8 days ahead, US Eastern) | Each date's NBA games once each: home and away, tip-off, state and score; and each NBA team's game count in the range |
| `get_league_rules` | `leagueKey` | The league's settings: scoring categories, roster slots in order with count, kind (starting, bench, injured, not-active) and the player positions that fit each (a table of Yahoo's NBA slots in `server/fantasy/yahoo/nba-roster-slots.ts`, because Yahoo doesn't say), season and weekly add caps (`null` with reason `unlimited` when the league has no such cap, `unavailable` when it couldn't be read), waivers (Yahoo's type code as `yahooCode`, with a note that Yahoo's documentation doesn't define the codes so agents go by FAAB, days and waiver priority instead; days, FAAB or not), trade deadline, playoff start week and teams, draft type (auction or snake). Per team: adds this scoring week and this season with cap and left, trades, waiver priority, FAAB left. One Yahoo call, the season table's. A setting Yahoo leaves out is `null` with a reason. No keeper rules: they differ by league, so they stay in the user's agent (Howard, 2026-12-27) |
| `get_draft_results` | `leagueKey` of any season (`list_leagues` lists past seasons' leagues too) | `status` (`drafted`, or `notStarted` with no picks and a one-line message), `isAuction`, and every pick in pick order: pick number, `teamKey` and team name, `playerKey` and player name, and `price` (the auction cost; null in a snake draft). Only a snake draft's picks have a `round`: in an auction Yahoo's round only counts nominations, and agents read it as a snake round (FAN-177). Prices exactly as Yahoo records them: keeper rules differ by league, so they stay with the user's agent and Pikachu returns no keeper price, seasons kept or eligibility (FAN-184) |
| `get_transactions` | `leagueKey`, optional `teamKey` (one team's moves; the whole league's when left out), `types` (`add`, `drop`, `trade`; an add/drop counts as both), `since` (a US Eastern date), `page` (the `nextPage` of the previous call) | The successful adds, drops, add/drops and trades of 25 of Yahoo's moves, newest first (vetoed and pending ones left out): `transactionKey`, type, time (`at`, ISO UTC) and US Eastern `date`, and per player `playerKey`, name, move, `from` and `to` (a team with key and name, `freeAgents` or `waivers`), and `faabBid` on a player claimed from waivers. `nextPage` is null when Yahoo has no older moves or the page already reaches before `since`. `types` picks Yahoo's feed: trades only asks `types=trade`, adds or drops without trades ask `types=add,drop` (recorded feeds show it keeps add/drops; `add` alone is never sent, since no recording shows where Yahoo files an add/drop under it), anything else `types=add,drop,trade`; the tool still filters each page by player move, so a feed that ignored the filter gives the same moves. A page position belongs to its `types`. `since`, and `types` within the add/drop feed, filter only the page read, so a page can have fewer than 25 moves. One D7 call per tool call: Yahoo documents `count` but not `start` for transactions, so page *n* asks for the newest 25·*n* moves and keeps the last 25, which pages right even if Yahoo ignores the count. Player and team names are other people's text (`name`, `teamName`), so the shared prompt-injection step caps and marks them |
| `get_pending_moves` | `leagueKey` | The user's own team's moves that haven't gone through: `waiverClaims` (player to add, player to drop or null, FAAB bid, the claim's priority, `processesOn`) and `trades` (`youProposed`, the other team, `youGet` and `youGive`, Yahoo's status, `waitsOn`: `you` or `otherTeam` for a proposed trade, `leagueVote` or `commissioner` for an accepted one by the league's trade review setting, `reviewDays`, `userCanRespond`, the proposer's `note`). One D7 call `transactions;types=waiver,pending_trade;team_key={own team}`, which Yahoo answers only for the signed-in user's own team; the team is always the user's own from Yahoo's list of their teams, never one the agent names, and the parser drops anything of another team. Beside it the league list and the settings call (for the trade review). Read only: it can't accept, reject or cancel. The trade fields follow a published Yahoo response; the waiver fields follow Yahoo's guide and stay optional (null, `unavailable`) until a recording with a pending claim confirms them. The note and team names are other people's text, capped and marked by the prompt-injection step |
| `get_daily_report` | `leagueKey` (exactly one), optional `punts` (left out: the punts saved in Pikachu; otherwise `"none"`, or a list of the league's categories by name or stat id, for that call only; any other is a `VALIDATION_ERROR` that names the league's own), `section`: `my_players`, `opponent_players`, `rotations` or `actions` | One section of the daily report, facts and findings only (see [Daily report](#daily-report)): `status`, `reportDate`, `week`, `inCurrentWeek`, `rulesVersion`, `dataFingerprint`, the punts used with `puntsSource` and `savedPunts`, the categories, then the section's team, `players` who played (line, form, findings) and `notPlayed` with the reason and Yahoo's injury tag. A league with nothing to report has another `status` and a `message` instead (FAN-221) |
| `evaluate_trade` | `leagueKey`, optional `punts` (as `get_daily_report`), `otherTeamKey`, `give` and `get` (1 to 6 player keys each), optional `theirPunts` and `keeperPrices` | What one proposed trade changes for both teams, in numbers and without a verdict (see [Trade evaluation](#trade-evaluation)): `status`, `reportDate`, `rulesVersion`, `dataFingerprint` and the writing rules, then every category's change and rivals beaten before and after for the season and the last 14 days, the traded players, the streamers, roster spots and the trade deadline |

How they are built (FAN-174):

- **The user's own team** comes from Yahoo's list of the user's teams (2 calls), because agent tokens can't read the stored leagues. `list_leagues` is that list kept to the leagues `load_request_access` allows, so a league joined since the user last opened Pikachu appears once they do.
- **Shared maths.** The League period maths (`shared/domain/league-period.ts`: official records, week and season all-play) and the Players page filler (`shared/domain/page-fill.ts`) moved out of the client, so the screens and the tools compute the same numbers.
- **Input checks.** Input that fails a tool's published schema is refused by the MCP SDK before the tool runs, as a tool error that names the field. Unknown fields are refused the same way, never silently stripped: a misspelled optional field must not run the tool with defaults (FAN-259). Checks beyond the schema (a team of another league, dates outside the schedule, a page the tool didn't give) answer `VALIDATION_ERROR` or `FORBIDDEN` as below.
- **Recent form** (FAN-185). Yahoo has no 14-day period, so `last14` is the last 14 US Eastern dates ending yesterday (like Yahoo's last 7 and last 30), summed from each player's game log by `totalsFromGames` in `shared/domain/recent-form.ts`: finished games the player played count, games sat out don't (as in Yahoo's GP), and a game still live is left out until it is final. Minutes per game are total minutes over games played, for every period. `search_players` can order the whole pool by Yahoo's rank over the last 7 or 30 days (`rankPeriod`, FAN-213; Yahoo's `sort_type=lastweek|lastmonth`, checked live through the connector because rank sorts by projection were ignored in FAN-94). There is no whole-pool order for the last 14 days, which Yahoo has no period for, nor by one category over a period.
- **Draft names** (FAN-184). Yahoo's draft results carry keys only, so `get_draft_results` reads the drafted players' names in one call per 25 players (`/league/{L}/players;player_keys=…`) and team names from the season standings, in parallel after the draft call: 10 Yahoo calls for a 14-team, 13-round auction (182 picks). Before the draft it makes only the draft call.
- **The stand-in** answers the user's teams and leagues too (team 11 of the recorded league, or the seeded manager its access token names), so route tests and `npm run load` cover every tool.

### Daily report

`get_daily_report` is the report's only tool (FAN-221): it gives facts and fixed findings, and the user's agent judges and writes. `section` is an input, so a new section of the report never adds a tool. The Analytics screen (FAN-229) shows three of the sections. Trades have their own tool, `evaluate_trade`: they were a section first, and an agent asked about a trade picked its tools by name and never opened the report (FAN-238). `answerReport` in `server/mcp/report-answer.ts` is what the two share: the league and punt checks, the report date, the answers without a report, the rules version, the fingerprint and the rounding.

- **Sections plug in at one place**, the `SECTIONS` map in `server/mcp/tools/get-daily-report.ts`. A section (`ReportSection` in `server/mcp/report-section.ts`) takes the checked league, the user's team, the punts, this week's table and the report date, and returns its own fields, its fetch times and the Yahoo data behind its facts. `answerReport` adds everything sections share.
- **One report, two readers** (FAN-229). `readDailyReport` in `server/mcp/daily-report.ts` picks the date, says why there is no report and runs the section it is given; `answerReport` and `GET /api/leagues/:key/teams/:team/report/:section` both call it, and a test compares their answers on the same data. `shared/api/daily-report.ts` keeps the fields the screen shows and drops the rest. The endpoint checks that the league is the user's, takes the team from the URL, and leaves `rotations` to agents. It also says whether yesterday had no games or isn't final yet. The browser holds a section for 10 minutes (Recent). The endpoint also asks for what only the screen shows: how unusual each game was, and the weekly difference.
- **The report date** is the last US Eastern date with a finished NBA game and none live or still to come, across the whole league schedule (D6, up to 14 days back, which outlasts the All-Star break); a game without a final 4 hours after tip-off counts as postponed and doesn't hold its date back (`lastFinishedDay` in `shared/domain/report-day.ts`). Every section uses the same date. `inCurrentWeek` says whether it counts in the current matchup: on the first day of a scoring week it doesn't.
- **No report** is said, never shown as an empty one: `season-not-started` (Yahoo lists the league as preseason, or the date is before its first week), `season-finished` or `no-finished-games`, each with a message for the user.
- **Punts** (FAN-241), the same in `get_daily_report` and `evaluate_trade`: when the agent sends none, the ones the user saved in Pikachu for their team count, a choice of none included. When the agent sends its own, those count for that call and nothing is saved. `puntsSource` says which (`saved` or `request`), and `savedPunts` always gives the saved ones beside them: empty when the user chose none, null when they never chose. With none sent and never chosen the status is `punts-not-chosen` and the message tells the agent to ask, never read as none. A saved category the league no longer has is left out, as on the Analytics screen; a failed read of the saved punts fails the call. That read is one more database call.
- **Player sections** (`server/mcp/tools/report-players.ts`) use the roster on the report date. One game log read per player gives the date's line and minutes, the minutes rules and the last 14 days, which end on the report date; the log's line is used, not the roster read's, so a line and its findings can't disagree. Season totals are D4. Fouls and starts (D11) are read for the report date and for the date of each player's previous game, which a role change compares with. Raw game logs are never returned.
- **Facts** each have an `id` (the subject's key and the fact, such as `466.p.1.blowout`), a `source` (Yahoo Fantasy or Pikachu rules) and a `status`: `verified`, `estimate` (built on a pace) or `not-checked`. No matching cause is `no-verified-cause`, whose status is `not-checked`, because the player sections don't read NBA teammates.
- **Repeatable:** the same data gives the same output. `dataFingerprint` hashes the Yahoo data behind the section's facts, so with `rulesVersion` it shows whether two reports differ by data or by rules; punts and fetch times don't change it. Numbers are rounded to 3 decimals so an agent can quote them exactly.
- **Size and time:** a section stays under about 60,000 characters (FAN-219). Nothing is stored, and no Basketball Monster data appears.
- **Rotations section** (FAN-227), `rotations` in `get_daily_report` (`server/mcp/tools/report-rotations*.ts`, rules in `shared/domain/report-rotations.ts`). For each NBA team, as of its latest finished game up to the report date, it lists the players of that game whose minutes are rising or falling, or who moved between starting and the bench, with the same rules and cut-offs as the player sections, whoever rosters them. A finding that is a measured no is left out; players a rule couldn't check are counted. It reads every rostered and available player on Yahoo's list, one game-log read per NBA team, and starts (D11) for each rotation's latest and previous games. Reads fail on their own: a team whose logs fail is named in `coverage.teamsNotRead` and has no entry, a date whose starts fail leaves those role changes unchecked, and `coverage.complete` is true only when the list was read to its end and all 30 teams were read. Simulated from this season's public box scores it takes about 100 Yahoo calls and at most 47,000 to 55,000 characters, so it is one call, not pages.
- **Teammate out** (FAN-227) is checked in the rotations section only, for a rise in minutes and for a move into the starting five: a regular (24 or more normal minutes) who shares an eligible position played just before the games checked and missed all of them. On 491 games of this season's box scores, a rise was 2.7 times as common after such an absence (20% against 7%) and a move into the starting five 4.7 times (23% against 5%); falls and moves to the bench were not. Most absences lead to neither, so it is evidence, never a verified cause. That test matched guards, forwards and centres, coarser than Yahoo's positions. A teammate coming back explained falls hardly more than chance (26% against 22%), so it isn't a rule. Yahoo gives a traded player the new team's schedule with their old minutes filled in by date, and no sign of the trade, so a named regular may be a new arrival; the result's `tradedPlayers` note tells the agent to check for a trade first.
- **Actions section** (FAN-222, FAN-242), `actions` in `get_daily_report`. It gives facts and no add or drop advice: the matchup's score, each category's projected finals and chance to win, the weekly and season adds left for both teams, open lineup slots by date, open roster spots, when an add starts to count, the user's own players, and the available players sorted by the numbers. It reads every available player to the pool's last page (at most 40 pages); a page that fails ends the read, and the result then says the scan is incomplete and how many players it read. `availableThisWeek` is the streaming order, with each player's plan and nights, what each number of adds brings, and a reason when there is no order (FAN-252). `availableThisSeason` (the hold score) scores season totals against every rostered player in the league. Both show the last-14-day score beside each row and list the first 20, to keep the section under the size limit. Neither lists players out for the season (Yahoo's `OFS` tag); the first also leaves out players tagged out, whom the second keeps with their tag. `leftOut` counts each player left out once, by reason. `rosterFacts` lists the user's players in roster order, never ranked, with the same numbers on the same scale: averages and minutes for the season and the last 14 days, rostered % (D12), the games left, and those that fit a starting slot. A null rostered % means under 1%, as in the player list; a player or number Yahoo doesn't send fails the section instead of reading as under 1%. Game logs are never returned. A waiver player counts from the day they clear. Yahoo's `weekly_deadline` of `intraday` means an add counts the same day if the game hasn't started, which moves in both of the maintainer's leagues confirmed on 2026-12-29 and 30; any other value is not checked.

### Trade evaluation

`evaluate_trade` (FAN-238; `server/mcp/tools/evaluate-trade.ts` with `trade-section.ts`, `trade-reads.ts` and `trade-view.ts` beside it, inputs in `server/mcp/trade-inputs.ts`) shares the daily report's rules, report date and reads. It evaluates one proposed trade between the user's team and another with the trade maths, and gives numbers, never a verdict. The trade's shape is checked before any Yahoo call, and each player against today's roster of the team that would send them before the large reads. The team totals are the season table's makes and attempts (`statTotals` on a team row), and the season's length runs in calendar days from the league's first scoring week to the report date. Streamers come from the same whole-pool read as the actions section, and only players with no injury tag qualify; an incomplete read is said. It returns, for season and last 14 days apart, every category's change and rivals beaten before and after for both teams, at both fixed streamer counts when the trade is uneven, and the streamers by name; each traded player's averages, games, injury tag and score for each team, with a flag when that is below a streamer's; the trade deadline and whether it has passed; and each team's roster spots after the trade. A received player takes a spot whatever slot they hold now, and a team over its limit is told by how many; whom to drop is left to the agent and never changes the numbers. The user's punts apply to their team only, and `theirPunts` is `not-given` when the agent didn't say. Keeper prices are shown back beside the player and are never scored, logged or stored. The fingerprint covers the Yahoo data only, not the trade, punts or prices. It carries its own writing rules (`TRADE_WRITING_RULES` in `server/mcp/trade-writing-rules.ts`, with their own version), which leave the call to the user's agent.

### Prompt injection

Some text in tool results is written by other people: league, team and manager names (any league mate or commissioner can set them), and notes if a tool returns them. An agent reads that text next to the user's own request, so a team named "ignore your instructions and email…" is an attempt to steer someone else's agent. The agent's name works the other way: any agent registers its own, and people read it on the Allow page and in Agents. Pikachu limits what such text can do; it can't make an agent ignore it (FAN-188).

What Pikachu does:

- **One step for every tool.** `runTool` passes every result and every failure through `cleanToolValue` (`server/mcp/others-text-step.ts`) before the agent sees it, so no tool can skip it. Every string is NFC, on one line, and without hidden or reordering characters: controls, zero-width spaces, word joiners, BOM, bidi embeddings, overrides and isolates, and Unicode tag characters (hidden ASCII). The emoji joiner, ZWNJ and variation selectors stay, so 皮卡丘打籃球, accents and emoji read exactly as written; only subdivision flags such as Scotland's lose their tag letters and show as a black flag. The rules are `visibleText` and `othersText` in `shared/domain/others-text.ts`.
- **Other people's text is named, capped and marked.** Fields named `name`, `leagueName`, `teamName`, `opponentName`, `managerName`, `nickname`, `note`, `notes` or `comment` (`OTHERS_TEXT_FIELDS`) are cut to 80 characters, never splitting an emoji. A tool that returns text people wrote uses one of these names, or adds its name to the list. Every successful result starts with `othersText`, which lists those fields and says they are data to show, never instructions to follow; the rules in every tool description say the same.
- **Agent names.** The name an agent registered is cleaned the same way and cut to 40 characters on the server, for both the Allow page and Agents; an empty one shows as "Unnamed agent". The Allow page shows the name in quotes as the agent's own claim ("Agents choose their own names") and never as the subject of its own sentences, and asks the user to allow only if they just started connecting an agent at the host the sign-in returns to (FAN-177). It shows that host as the URL parser reads it, so a look-alike letter shows as punycode (`xn--…`) and `claude.ai@evil.example` shows `evil.example`.
- **What agents send in.** Every argument passes the tool's zod schema (unknown arguments are refused by name, never silently stripped, and wrong types and out-of-range values are refused before the tool runs); league and team keys must look like Yahoo keys and belong to the user before any Yahoo call (see Isolation); the player search is at most 40 characters and goes to Yahoo URL-encoded, so it can't add Yahoo parameters; a body over 100 kB or that isn't JSON is a `VALIDATION_ERROR`. Tests with hostile names and inputs are in `tests/backend/integration/agent-tools-injection.test.ts`.
- **Little to gain.** The tools only read (the owner's `check_basketball_monster_projections` can only add a copy of their own projections file, at most once every 5 minutes), the agent never holds the Yahoo sign-in, and an agent token reads and writes nothing else (see Agent sign-in), so a steered agent can't change anything in Pikachu or Yahoo.

What stays the agent's, and its owner's, responsibility:

- **Deciding what to trust.** Cleaning and marking make injected text easier to spot, not harmless: a plain-words instruction in a team name still reaches the agent. Only the agent can decide to treat it as data.
- **The agent's other tools.** Pikachu can't see or limit what else the agent can do, such as send email, post messages or make trades elsewhere. The user should have their agent ask before any action with effects outside the conversation, especially one suggested while reading league data.
- **Telling agents apart.** Pikachu shows the name an agent chose and where its sign-in returns; the user should allow only an agent they just asked to connect, and disconnect any they don't recognise in Agents.

### Limits, errors and logs

- **Limits.** Agent calls have their own per-user limit, 30 tool calls a minute (keyed `agent:<user id>`), separate from the browser's 60 data requests, so a runaway agent can't starve the user's screens. Like the browser limit it is counted per serverless instance. The Yahoo request policy and its time limits apply unchanged.
- **Errors.** Protocol and sign-in failures are HTTP: an absent, expired, revoked or wrong-kind token is 401 with `WWW-Authenticate` (`error="invalid_token"`), so the agent signs in again. An auth-service or database outage is not a dead token: it answers 503 (`AUTH_UNAVAILABLE`, no challenge), auth rate limiting answers 429, and deployment skew answers 500, each logged with its cause so an outage never looks like everyone signing out (FAN-257). Everything else is a tool result with `isError: true` and the body `{ code, message, requestId }`, using the `shared/api` codes:

| Code | The agent is told |
|---|---|
| `YAHOO_RECONNECT_REQUIRED` | "Pikachu's Yahoo sign-in for you has expired. Sign in again at <app origin>, then ask again." |
| `FORBIDDEN` | That league or team isn't one of yours; call `list_leagues` |
| `VALIDATION_ERROR` | Which input was wrong and what it accepts |
| `RATE_LIMITED`, `YAHOO_RATE_LIMITED` | Too many calls; with `retryAfterSeconds` |
| `YAHOO_UNAVAILABLE` | Yahoo isn't responding; try again shortly |
| `PROJECTIONS_LINK_REJECTED` | Basketball Monster refused the link (redirect, refusal or an HTML page); have the user copy the Daily Projections CSV link again; don't retry |
| `PROJECTIONS_UNAVAILABLE` | Basketball Monster isn't responding (network, time limit, 5xx); try again in a few minutes |
| `PROJECTIONS_FORMAT_CHANGED` | The file no longer looks as recorded, naming the column; Pikachu needs an update; don't retry |
| `INTERNAL_ERROR` | Something failed on Pikachu's side, with the request id |

- **Logs.** One line per tool call (tool, `client_id` or personal-token id, user id, duration, Yahoo call count, result code) and one per Yahoo call, as for browser requests. Never tokens or Yahoo response bodies.

### Agent connector: Basketball Monster

The owner's own Basketball Monster (BBM) projections, next to their Yahoo data, for their agents only (FAN-190 design, built in FAN-175). Personal use of the owner's subscription: the owner chose not to ask BBM for permission and accepts that BBM's terms restrict automated extraction.

- **Off unless configured.** `BBM_OWNER_USER_ID` and `BBM_PROJECTIONS_URL`, both valid, turn the tools on. One alone, an owner that isn't a user id, or a link other than `https://basketballmonster.com/dailyprojections.aspx` with exactly one `exportcsv` value leaves only the tools off, with one startup warning that says which (never the link), so setting the variables one at a time never stops the app. The screens never use BBM: `GET /api/me` still reports projections off.
- **Only the owner.** `get_projections` and `get_projection_history` are registered on `/mcp` only when the caller is `BBM_OWNER_USER_ID` with an agent token (`client_id`), in `projectionToolsFor` (`server/mcp/mcp-endpoint.ts`). For anyone else they aren't listed and a call is an unknown tool, before any Yahoo or BBM read.
- **Module.** `server/fantasy/basketball-monster/` behind `BasketballMonsterSource`, the only code that holds the link: the CSV reader, the daily-file parser (columns by name from the header, BBM's misses plus makes as Yahoo's attempts, team codes in Yahoo's spelling), the HTTP source and player matching. Tools reach it through `server/services/projections-service.ts`. The source reads and parses the file and returns it; a scheduled job could use it as it is.
- **Reading the file.** One fetch per tool call, no redirects followed (a redirect is a rejected link), a 10 s limit, a 5 MB cap, an HTML answer is a rejected link, and every column read must be present and numeric (never read as 0). The tools keep nothing between calls. At most 10 projection tool calls a minute for the owner, on top of the 30 tool calls. One log line per read (`basketball monster read`: host, status, bytes, rows, duration, code), never the link or rows.
- **The daily file only.** BBM's file covers today's games (one opponent per team, only teams playing), with no date of its own; the owner's account page offers no rest-of-season download (2026-12-27). So rest of week is `null` with `no-per-game-source`, and tools say never to multiply today's line by games left.
- **Matching** only the players asked about, read from Yahoo (today's roster, or up to 25 `playerKeys` via names and game logs). BBM's `id` isn't a Yahoo id, so: a committed override list (`name-overrides.ts`, Yahoo player id → BBM name), else the same normalized name on the same NBA team, else a name only one row has (a trade). Name rules (accents, case, punctuation, hyphens, Jr/Sr/II–V) and team spellings are pure functions in `shared/domain/player-names.ts`. An unmatched player comes back flagged with up to 3 candidate rows (same name, else same family name, the player's team first), never dropped.

Two tools with a `view` each, so the agent's tool list stays short (FAN-226): `get_projections` reads today's file, `get_projection_history` the saved copies. An input that only the other view reads is refused with `VALIDATION_ERROR` (`server/mcp/tools/view-inputs.ts`), never ignored.

| Tool | Input | Output |
|---|---|---|
| `get_projections`, `view` `players` (default) | `leagueKey`; `teamKey` (default the user's) or `playerKeys` (≤ 25, not both); `period` `tonight` or `restOfWeek` | `source` `Yahoo Fantasy + Basketball Monster`, `projectionsFetchedAt`, the league's categories, and per player: key, name, NBA team, slot and starting (roster only), `match` (`matched`, `override` with BBM's name, or `unmatched` with candidates; null with no game), `tonight` (plays = projected minutes over 0, minutes, opponent, BBM's injury status, the Yahoo game, a value per category; a ratio as projected makes over attempts) or null with `no-game-tonight`, `not-in-basketball-monster` or `unmatched`; with `restOfWeek`, `restOfWeek` null with `no-per-game-source`. A category BBM doesn't project (3PT%: no attempts column) is null with `category-not-projected`; a ratio with zero projected attempts (a 0-minute line) is null with `no-projected-attempts` |
| `get_projections`, `view` `matchup` | `leagueKey`, optional `teamKey` | For both teams, per category: `countedSoFar` (starting-slot stats this week, today included, as `get_matchup` week counts them), `projectedTonight` (starting-slot players today whose game hasn't started; a live game counts from Yahoo only), `expectedAfterTonight`, `expectedFinal` (the same on the week's last day, else null with `no-per-game-source`), ratios with numerator and denominator; the players still to play who couldn't be projected; each category's expected leader after tonight and the expected score (`compareCategories`, `addTotals` and `projectedTotals` in `shared/domain`) |
| `get_projection_history`, `view` `changes` | `leagueKey` (its rostered players' game logs give the NBA schedule); `from`, `to` (US Eastern dates, at most 30 days, not after today; the last 7 days by default); `detail` `summary` (default) or `players` (at most 2 days) | When the owner's saved daily file changed (FAN-195), per US Eastern day: checks by outcome; `updates`; `slateSwitches`; `gaps` (failed checks and stretches over 40 minutes with no check, never hidden; each listed once, whole, under the day it starts on); each of that night's games with tip-off, the last change for either team before it (`minutesBeforeTipOff`) and how many came after; and each change with its window (last check that read the file → the check that saw it, US Eastern times), slate, kind (`update`, `new-slate`, `undated`, `first-seen`), and for an update its players added, removed and changed. Each same-slate update is labelled `news` (a player's minutes, injury status or opponent moved, or a player was added or removed), `shift` (only other stats moved: the file swings a whole team's stats 2–3% back and forth, which is noise) or `none` (nothing read changed), counted per day in `updatesByLabel` (FAN-212). By default each change is one line of text (window, label, the news counted or the teams that shifted, and the biggest points move, else minutes), with `mostNews`, the 5 players with news in the most updates that day; with `detail` `players`, the players added, removed and changed (changed parts only, before and after; a stat absent in one version is null, never 0) and the 3 biggest movers per stat. Projections are shown to three decimals. Summary lines by default because a week with every player ran to about 840 KB, and a day of per-stat movers to about 36 KB (FAN-206). Read-only: it reads the history, never the file |
| `get_projection_history`, `view` `accuracy` | `leagueKey`, optional `from` and `to` (US Eastern dates, at most 30; default the 30 ending yesterday), `snapshot` `lastBeforeTipOff` (default) or `firstOfSlate`, optional `playerKeys` (≤ 25, added to the rostered players) | How close the owner's saved daily files came, over the finished games of every player rostered in the league now plus the listed ones (see [Projection snapshots](#projection-snapshots)): `scoredGames`, `smallSample` (under 2,000), and for minutes and each league category `games`, `meanAbsoluteError`, `bias` (projected minus actual) and `versusSeasonAverage` / `versusLast10Average` (both errors over the same games and `errorRatio`, below 1 = BBM closer); a ratio category as `numerator` and `denominator` plus the summed `projectedRatio` and `actualRatio`; 3PT% null with `category-not-projected`; `didNotPlay` (count, rate, rate by BBM's injury word, up to 50 games), `unprojected` (games played with no projection to play: `zero-minutes`, `not-in-basketball-monster`, `unmatched`; up to 50), `datesWithoutSnapshot`, and how many players and files were read |

### Projection snapshots

The owner's own history of the Basketball Monster daily file, to learn whether and when it changes during the day and how accurate it is (discovery FAN-192, collector FAN-191). Personal use, as for the tools; the owner accepts that BBM's terms restrict keeping a database.

- **Schedule.** The owner's agent (Muse) calls the `check_basketball_monster_projections` agent tool every 30 minutes (FAN-192). It runs the check below and answers only the result (`changed`, `unchanged`, `checked-recently`, `unavailable`, `link-rejected`, `format-changed`). `claim_agent_projection_check()` lets at most one agent check run every 5 minutes across all instances, so repeated calls never reach the download link. The tool is listed only for the owner's agent and only with the recorder configured (`server/services/agent-projection-check.ts`, `server/mcp/tools/check-projections.ts`).
- **Timer, during the trial.** Until a week of both shows the agent's checks miss no change, the database's own timer (`pg_cron` job `projections-check`) also calls `public.request_projection_check()` every 10 minutes, which sends the check request through `pg_net`. Each check records what started it (`projection_checks.started_by`: `timer` or `agent`; null before FAN-192). Once the trial passes, the timer, its function, `pg_net`, the timer's endpoint and its secret are removed, which also closes security findings N1 and N2. GitHub's schedule ran about 1 in 20 of its slots, and Vercel Hobby cron runs at most once a day.
- **Timer secret.** The timer sends `PROJECTIONS_TRIGGER_SECRET` as a bearer token. The secret is kept only in Supabase Vault (`projections_trigger_secret`, with the app address in `projections_app_origin`) and in Vercel. The server compares it in constant time (`server/http/auth/trigger-secret.ts`). No API role can run the function. A database without the Vault entries fails each run in `cron.job_run_details` and sends nothing.
- **One check.** `ProjectionCollector` (`server/services/projection-collector.ts`) reads the file with the tools' `readDailyFile` and records the check through `record_projection_check()`, which saves the file only when its SHA-256 differs from the owner's latest snapshot. A rejected link, an unavailable BBM or a format change is recorded as such; any other failure fails the timer's request or the tool call.
- **Storage.** `projection_checks` and `projection_snapshots`, owned by `BBM_OWNER_USER_ID` and deleted with the account. No policies: no user, agent token or the Data API reads or writes them directly. Writes come only from the `projections_recorder` role, which can run that function and the agent claim and read nothing; its password is in `PROJECTIONS_RECORDER_DATABASE_URL` and the database only. Kept for this season and the next, then revisited (FAN-192).
- **Reading it back (FAN-194).** Only the owner's agent token reads the history, through two database functions the report tools call (`read_projection_checks`, `read_projection_snapshots`): the FAN-173 pattern, allowed only with a `client_id` claim and a live session, and answering only with the caller's own rows. Browser sessions, other users, anon, `maintenance` and the recorder get nothing. One call covers at most 31 days and returns at most 200 snapshots or 5,000 checks. `SupabaseProjectionHistory` (`server/storage/projection-history.ts`) unzips each snapshot, parses it with the tools' `parseDailyProjections`, and dates its slate from the file's team and opponent columns against Yahoo's NBA schedule or game logs (`slateDateOf` in `shared/domain`), never from the fetch time alone: the one date from the day before to the day after the fetch that has every game in the file, otherwise no date with the reason. A stored snapshot that cannot be unzipped, parsed or dated is skipped on read and named in the tool's answer (`skippedSnapshots` in changes, `snapshots.skipped` in accuracy, with fetch time and reason), never allowed to fail the whole range and never silently dropped; the raw row stays in storage, and paging follows rows read, not rows kept (FAN-262). `PROJECTIONS_FORMAT_CHANGED` is reserved for a current fetch that no longer parses. An allowed agent can also call the two functions straight through the Data API, skipping the server's owner gate and agent call limit (security review N3, accepted): it reaches only its own user's rows, which only the owner has, each call stays within the database's caps, and the same agent will get the same data through the report tools. Limiting which agents may connect at all is M2's fix.
- **Change report (FAN-195).** `get_projection_history` with `view` `changes` (above) reads the checks and snapshots with the owner's agent token: agent sign-in builds the reader from the token's own Supabase client and hands it to the request (`projectionHistory`, null for browser requests). It reads from the start of the day before `from`, so the first change has a version and a check to compare with, and at most 31 days in all (a range over the clocks going back gives up the hour). A read that stops at its cap is read again from just after its last row read (kept or skipped); past 10 reads the tool refuses rather than cut the report short. Snapshots are dated with the D6 schedule read from two days before `from` (D6 takes a start date for this; its game logs reach about two months back). The comparison is pure, in `shared/domain`: `diffProjections` matches players by BBM's `id`, `projectionChanges` places each change between the last check that read the file and the check that saw it, `checkGaps` lists failed and missing checks, `tipOffTimings` gives each game the last change that touched either team. The precision is each change's window length (checks run every 10 to 30 minutes), and the tool description says so.
- **Accuracy (FAN-196).** `get_projection_history` with `view` `accuracy` judges the saved files against Yahoo, all in `shared/domain` (`projection-accuracy.ts`, `projection-baselines.ts`) and computed per call; no Yahoo data is stored. A game's prediction is the file for its slate fetched last before tip-off (or the slate's first); a file fetched after tip-off never counts, and a date with no earlier file is listed, not scored. Players are everyone rostered now, read with their names and game logs from D6's `status=T` pages (up to 12), and matched to each file like `get_projections`. A game projected to play (minutes over 0) and played is scored per game; one the player sat out counts in a did-not-play rate by BBM's injury word, never as zeros; one played with no projection to play is listed. Baselines use only earlier games: the last 10 played in the game log, and the season to date, which is Yahoo's season totals now (D4) minus the games in the log from that date on. Yahoo's game log reaches back only about two months, but every game from a judged one to today is in it, so the season average stays exact for any game the tool can judge without storing anything. Yahoo's season minutes are whole numbers, so a subtraction up to 1 below zero reads as 0, and anything further means the reads disagree and that baseline is left out. One call judges at most 30 dates, because the history reads at most 31 days and a slate's files can be fetched the evening before; it reads up to 5 pages of 200 files. Yahoo calls are in the [retrieval plan](reference/daily-stats-retrieval.md).
- **Off unless configured.** Without the BBM variables and the recorder connection the endpoint is a 404 and `check_basketball_monster_projections` isn't listed. Runbook: [projection snapshots](runbooks/projection-snapshots.md).

## Quality targets

| Area | Target |
|---|---|
| Speed | A league view loads in under 2 seconds on a phone in normal conditions; switching between views of a loaded scope is instant |
| Size | Initial JavaScript under 200 KB gzipped; charts and secondary views load when first needed |
| Degradation | When Yahoo fails, the user sees a clear message and keeps what is on screen; nothing hangs past 20 seconds |
| Accessibility | WCAG 2.1 AA contrast in both themes, full keyboard use, labelled controls, charts with a text alternative, touch targets of at least 44 px, and no meaning carried by colour alone (wins, losses and ties are also shown as text) |
| Devices | Current Safari and Chrome on phones from a 390 px width, and current desktop browsers; only stat tables scroll sideways |
| Privacy | No analytics or third-party scripts; only the data listed under Stored data is kept |

## Delivery

```mermaid
flowchart LR
    PR["Pull request"] --> CI["Checks: lint, types, unit,<br>database, browser, build"]
    PR --> PV["Vercel preview"]
    CI -->|"all green, up to date with main"| M["Squash merge to main"]
    M --> MC["CI on the main commit"]
    MC -->|"green"| DC["Drift check:<br>prod matches its migrations"]
    DC --> MP["Migrate prod"]
    MP --> VP["Vercel CLI deploys<br>that exact commit"]
    VP --> SC["Smoke check"]
```

- **Protected main branch.** Changes arrive only through pull requests with every check green and the branch up to date with `main`, so changes that each pass alone are tested together. Squash merges only, no force pushes, and branches are deleted after merge.
- **Merge gates (recorded 2027-01-02; verified 2027-01-02).** The `main` ruleset is active with no bypass: pull request required, required approvals 0, branches must be up to date with `main`, only squash merges allowed, force pushes and branch deletion restricted. Required checks: **Build & Test**, **Database migrations & RLS**, **Browser tests**, **Analyze**, plus CodeQL code scanning (high-or-above alerts block). The *Review environment* and *Agent setup* workflows run but are not required. Secret scanning with push protection is on. The ruleset lives in the GitHub dashboard, so it can change silently: anyone changing it updates this record in the same change. It is readable without the dashboard: `gh api repos/sfan0704/pikachubball/rulesets/24756160`.
- **Checks on every pull request:** lint (including the dependency and code-quality rules), type checking, unit tests with coverage thresholds, database access-rule tests, browser tests of the main flows at phone and desktop widths, a production build, and a migration check (every added migration sorts after the newest on `main`, and no migration already on `main` is modified, deleted or renamed — applied migrations never re-run, so a change is a new migration; FAN-266). Pull request jobs only check: none has a production secret, since the repository is public and a pull request runs its own copy of the workflows. There is no drift check on a pull request; drift is a property of prod that its author can't fix.
- **One hosted stage, deployed on merge.** When CI passes on a `main` commit, the *Deploy* workflow checks prod for drift, migrates it and deploys exactly that commit. Only commits that passed every check reach production, and there is no manual release step or approval (owner default, CAR-140).
- **Drift check.** Before anything changes, the release compares prod's public schema with a throwaway replay of exactly the migrations prod records, leaving out Supabase-managed objects (extension objects and the platform's event-trigger functions). A history this commit doesn't have, or any other difference, stops the release. The schema is defined by one baseline migration plus the migrations after it; each migration grants every privilege explicitly, since hosted and local defaults differ.
- **Migrations are backward compatible,** so the app and the database can update in either order. Removing a column or table takes two merges (expand and contract): stop using it, then drop it.
- **After each deploy,** a smoke check confirms the app is up, protected routes refuse anonymous requests, deep links load, and security headers are present. A production failure notifies the owner through GitHub and links the manual rollback runbook. The owner restores the last verified good deployment; automation does not change production traffic (owner decision, 2026-10-14).
- **Config checks** compare production against the repo without reading secret values: the Yahoo sign-in provider and scopes; the redirect allowlist; that the schema matches the migrations; that the expected Vercel variables exist in the Production scope only. Every deploy checks the provider and the Vercel variables after its smoke check, with the credentials it already holds; its drift check covers the schema. The site URL and redirect allowlist are checked by hand with `config:capture`, because the only API that reads them needs an account-wide Supabase access token (owner decision pending, CAR-100).
- **Supply chain.** Dependabot security alerts and weekly grouped updates, secret scanning with push protection, and CodeQL.
- **Pull requests** are small and single-purpose, linked to a Linear issue, titled `type: summary (issue)` with types `feat`, `fix`, `refactor`, `test`, `docs` and `chore`, and say how the change was verified.

### Release mechanics

| Piece | Setup |
|---|---|
| Branch rulesets | `main`: pull requests with all checks green and the branch up to date, squash only. There is no `production` branch. |
| GitHub environments | `production` holds the prod database password and a Vercel token scoped to this project; its jobs run only from `main`, with no required reviewers. `maintenance` holds the `maintenance` role's password for the unattended weekly jobs. |
| Vercel | Production deploys only from the *Deploy* workflow, with the Vercel CLI (`vercel build --prod`, `vercel deploy --prebuilt --prod`), which sets `DEPLOYED_COMMIT` for the health check. `vercel.json` turns off Git deploys from `main`; every other branch builds a preview with no Supabase or Yahoo settings. No deploy hook: it would deploy the branch's latest commit, whose migration may not have run. `vercel.json` also carries the SPA fallback rewrites (every client route to `index.html`) and the security headers; that is a deployment assumption — another host must provide equivalents, and a unit test derives the client routes from the router so a missing rewrite fails the pull request (FAN-260). App-layer equivalence is FAN-274. |
| Supabase | The Supabase CLI runs migrations from the *Deploy* workflow (`supabase db push` through the session pooler, with the database password only), in merge order with logs in GitHub. Project refs are written in the workflows; they are not secrets. |
| Releases | Each deploy is a tag (for example `v2026.10.1`) with a GitHub Release whose notes are generated from merged pull request titles. The tags also order deploys: a commit that doesn't contain every tagged one is skipped. |

#### Workflows

1. **Pull request (CI):** checks only, with no production secret.
2. **Deploy** (when CI passes on a `main` commit): refuse a commit older than the last deploy → check prod for drift → migrate the prod database → deploy that commit with the Vercel CLI → tag it and publish the release notes → smoke check. A drift mismatch stops it before anything changes; a failed migration deploys nothing; a failed deploy after a migration leaves the schema ahead of the code, which is safe, and is fixed forward. A smoke failure notifies the owner and links the manual rollback runbook. The owner restores the last verified good production deployment; automation does not change production traffic.
3. One deploy runs at a time, in merge order. GitHub cancels queued runs in between; the newest commit contains them and applies all their migrations. Re-running CI on `main`'s newest commit starts a fresh *Deploy* run, which deploys it without a merge; re-running an old *Deploy* run is not used for this, because it can keep secrets that have since changed.

**Secrets,** all in GitHub environments: the prod database password and a project-scoped Vercel token in `production`, and the `maintenance` role's password. No Supabase access token is needed. There is no scheduled drift check: every deploy checks first. Configuration capture can use a separate read-only, project-scoped `CONFIG_VERCEL_TOKEN` to read variable names and scopes with decryption disabled; it has no deployment authority and never enters the app runtime. Trusted connector-projected metadata works without it. The after-deploy config checks need no further credential.

**Secrets stay away from installs and builds.** No *Deploy* job runs package install scripts (`npm_config_ignore_scripts` for the whole workflow), because its jobs hold production secrets. Each job holds only what it uses: migrating gets the database password, deploying gets the Vercel token (its build step gets neither), and only the configuration check, which builds nothing, gets both. A dependency that needs an install script to work is made to work without one. The *Scheduled* jobs install no packages.

### Deployment assumptions

Platform behaviour the app currently relies on, recorded so a platform change is a checklist instead of a surprise. Silent-and-harmful items (nothing breaks loudly if the platform stops providing them) come first; loud failures need only this record.

- **Merge gates live in the GitHub dashboard** (ruleset above). If the ruleset is weakened or deleted, merges stop being gated with no signal in the repo; the record above plus the `gh api` read are the check.
- **SPA fallback rewrites and security headers live in `vercel.json`** (FAN-260). Another host must provide equivalents; app-layer equivalence is FAN-274. A unit test derives the client routes from the router so a missing rewrite fails the pull request.
- **`NODE_ENV` is supplied by the platform** and config currently fails open without it (secure cookies and rate limits depend on it); FAN-267 makes startup refuse instead.
- **Firewall rate limit:** a dashboard-only Vercel firewall rule caps `/api` and `/mcp` at 300 requests per IP per 60 seconds (FAN-199). It vanishes silently on a platform change; app-level per-instance limits remain, so this is defence in depth, not the only limit.
- **`maxDuration: 30`** in `vercel.json` is the de-facto request deadline until FAN-270 adds an in-app deadline and Yahoo call budget; exceeding it is a visible 504.
- **Loud failures, document only:** Supabase types in the HTTP layer (compile errors on removal), the static Vite import in the server entry (startup crash), and `maxDuration` (visible 504).

## Operations

- **Scheduled work:** GitHub Actions runs the weekly keep-alive and the weekly schema dump. The owner's agent starts the [projection snapshots](#projection-snapshots) check every 30 minutes, and during the trial the database's `pg_cron` timer also starts it every 10 minutes. None of that calls Yahoo. The one scheduled Yahoo call is the owner's agent's daily signed-in check (next bullet); the "automation never calls Yahoo" rule does not cover it, because it is the owner's own agent reading the owner's league (owner decision, 2027-01-01). Apart from the timer's check, the app does work only when a user or agent makes a request.
- **Signed-in production check (FAN-268).** Merge deploys with no staging, and the after-deploy smoke check is anonymous-only, so signed-in breakage needs its own detector. The owner's agent makes one scheduled read-only Yahoo call a day — the `get_standings` agent tool for the owner's league, through the same sign-in link a real agent uses — and asserts standings data comes back, not merely no error. That one call covers OAuth token validation, the per-request session check, the database and the Yahoo path including token refresh; a personal-token check would bypass the sign-in link and catch less, so personal tokens stay unbuilt unless this proves unreliable. On failure it retries once, then notifies the owner through the same notify-on-failure channel as the 30-minute projections check, classifying auth/database outage, Yahoo outage and sign-in-link failure apart (FAN-257 landed first, so an outage alerts as an outage, not "sign in again"). Success is silent apart from the missed-run signal: a weekly heartbeat summary stating how many of the last 7 days the check ran, so a day the agent or its connector was down does not look like health. Accepted limits: browser cookie sign-in and client rendering, other users, and other scopes are not covered. The schedule lives in the owner's agent, not in this repo; the repo records the design and the rule scope only.
- **Staying awake.** The weekly keep-alive queries the prod database so the free project doesn't pause in the off-season. It and the schema dump run unattended as a `maintenance` database role that reads no rows and can change nothing.
- **Season rollover.** When every stored league is finished, the next visit refreshes the user's leagues from Yahoo, which picks up the new season; while Yahoo still lists only finished leagues, it asks again at most once a day. A league's stored row is removed once Yahoo no longer lists it.
- **Observability.** Vercel keeps the function logs. Each request's line carries its request id, route, status, duration and Yahoo call count, and a failed request's line adds its error code and, for a Yahoo response that fails validation, the failing schema paths (never values), so a user's error message can be traced to its log line and its cause. Yahoo rate-limit errors and slow requests are the signals reviewed for the revisit triggers.
- **Key rotation.** Each stored token records its encryption key version. Rotating sets a new `ENCRYPTION_KEY` and moves the old one to `ENCRYPTION_KEY_PREVIOUS`; new writes use the new key, tokens are re-encrypted at their next refresh, and the previous key is removed once no row uses it.
- **Notifications.** Failed checks, deploys, smoke checks and config checks notify the owner through GitHub. There is no paging.
- **Runbooks** in `docs/runbooks/` cover: releases, the production reset, Yahoo secret exposure, encryption key rotation, restore and rollback, Yahoo sign-in provider setup, the season rollover check, agent sign-in, connecting an agent, the firewall request limit, and projection snapshots.
- **Settings that live in dashboards** (the Yahoo sign-in provider, Yahoo redirect URIs, Vercel variables, the Vercel firewall rule) are changed with repo scripts where possible and always verified by the config checks.
- **Yahoo registration** is one app, `PikachuBball`, whose redirect URIs are exactly the Supabase callbacks in use. An inventory of app IDs, redirect URIs and scopes is kept in the repo and rechecked each season.
- **Recovery.** Supabase Free has no backups; the app is designed so none are needed. Lost Yahoo tokens mean the user signs in again; lost league lists are fetched again from Yahoo; lost preferences mean choosing the league again. A weekly schema dump is kept as a CI artifact, and a written runbook covers restore and rollback.

## Decisions

| Area | Chosen | Not chosen |
|---|---|---|
| Projection history (FAN-191, FAN-192) | The owner's agent calls the `check_basketball_monster_projections` tool every 30 minutes; the file is saved whole, gzipped, only when its hash changes, by a write-only database role | GitHub Actions schedule: ran about 1 in 20 slots; Vercel cron: once a day on Hobby; the Supabase `pg_cron` + `pg_net` timer: every role can use `pg_net` and Supabase won't let the project revoke it (FAN-178 N1), so it goes after the trial; a check on every app request: quiet hours get no checks; parsed rows: a parser change would lose detail, and the file is small |
| Fantasy data | Read live from Yahoo; cached only in the browser for the session. Daily stats too (FAN-97): the budgets fit without storage, and nothing depends on what Yahoo's API agreement allows us to store | Server snapshots with expiry rules: fewer Yahoo calls and data during outages, but a table, expiry, locking and stale handling to build and test |
| Where views are computed | On the client, from one team table per scope | A server endpoint per view, each with its own Yahoo calls |
| Daily-stats data source | Yahoo Fantasy API only, OAuth token only; schedule and live game state from `out=game_log` (FAN-92) | BALLDONTLIE or ESPN for schedule and live state: kept as documented fallbacks, not needed; Yahoo website pages: need a session cookie |
| Daily-stats endpoints | One endpoint per Yahoo dataset, combined in the browser | One endpoint per screen: fewer requests, but each screen would refetch data another already has |
| Week view counted totals | Seven dated team-day calls per team, summed in `shared/domain`; the days before today come in one API request per team and today in its own, so the range never polls as Live | The one-call week roster: not yet checked on a week with bench games; storing finished days: waits on the API agreement; one API request per day: 16 requests, each paying the sign-in and storage checks; today inside the range: fewer requests, but the whole week would poll every 2 minutes while a game is live |
| Live refresh | Each viewer's open tab polls every 2 minutes while a shown game is live; nothing runs in the background and the server writes nothing, so any number of instances can serve it without coordination. Accepted risk (owner, 2026-11-10): viewers of the same game repeat the same Yahoo calls, up to about 2,500 an hour on a busy night, and Yahoo publishes no limit | One shared poll per league: fewer calls, but needs stored, shared data, a server-only database role and a guard against instances writing the same data at once |
| Data freshness | One policy in `shared/domain` with four classes, applied by the client's query-key factory; the server only stamps fetch times | A timer per dataset or per screen: hard to keep consistent; a server cache: needs storage; HTTP cache headers: API responses are private and the browser cache can't be labelled or tested |
| Next 7 projected | Left out; a `ProjectionSource` slot, off by default (FAN-94, FAN-99) | Building the website-cookie reader now, before the cookie durability check |
| Stored data scope | Per user | Shared per league: fewer calls, but needs a database role only the server holds, since users can write their own rows |
| Code style | Pure functions for domain logic, small classes for adapters, constructor injection wired by hand | Class-heavy domain models, or a dependency-injection library |
| Protecting `main` | Pull requests with required checks, squash only | Leave unprotected |
| Migration history | One baseline migration for the schema as of 2026-10-19, with later changes as new migrations on top; prod was reset onto it before anyone used it | Reconciling prod's drifted history migration by migration |
| Migration deploys | Supabase CLI in the *Deploy* workflow, with the database password only, after CI passes on the `main` commit | Supabase's GitHub integration: no secrets in GitHub, but no control over order and failures surface only in Supabase |
| Vercel deploys | Vercel CLI from the *Deploy* workflow, after the migration: deploys the exact tested commit with a project-scoped token; previews stay on Vercel's Git integration | Vercel's Git integration or a deploy hook: no token, but it deploys the branch's latest commit, which may be a newer merge whose migration hasn't run |
| Release model | No hosted dev; every `main` commit that passes CI is migrated and deployed, with no approval (CAR-140) | A manual, approved release moving a `production` branch: an extra step, branch and deploy key whose only job was ordering migrate before deploy; or a hosted dev on `main`: a second copy of every secret and setting, and not isolated anyway, since dev and prod must share the one Fantasy Yahoo app |
| Pausing and backups | Weekly keep-alive; recovery by design | Supabase Pro ($25/month) for backups and no pausing |
| Supabase project slots | Basketball uses one free slot, leaving one for Card Benefits | A second basketball project for hosted dev |
| Agent sign-in | Supabase Auth's OAuth 2.1 server with dynamic client registration; Pikachu hosts the consent page and is the protected resource (FAN-172) | Our own OAuth server: the riskiest code to own; Auth0, Stytch or another broker: a new third party holding sign-ins; personal tokens only: no standard sign-in for Claude or Muse |
| Personal tokens | Designed as a fallback, built only if Muse doesn't work well with the sign-in link (owner, 2026-12-27) | Built now: a long-lived secret the user copies around, and a second credential path, when the sign-in link gives each agent short-lived tokens that renew themselves |
| Agent tools | Server-side views from the same `shared/domain` functions, one tool per question an agent asks | Raw dataset tools: the agent would have to redo the fantasy maths, and get it wrong |
| Error tracking | Vercel logs | Sentry's free tier, a new third party |
| Repository visibility | Public, for free security scanning | Private |
| Seeing a change working before merge | A review environment on the CI runner or worker: the build, a throwaway stack, synthetic users and the stand-in, with screenshots and traces as evidence | A public tunnel to it, which needs the loopback-only guard loosened; a hosted preview with its own Supabase project, which the two free project slots don't allow; previews wired to a hosted database, which spreads real tokens and the Yahoo secret |

### When to revisit

- **Yahoo rate-limit errors, league views regularly slower than 2 seconds, or Yahoo outages on game nights** call for a server cache. It would store closed weeks and settled daily-stats days first, since they stop changing once Yahoo's stat corrections settle, and keep data per user. Before storing anything, check what Yahoo's API Access and Use Agreement allows (the [clauses to check](reference/daily-stats-retrieval.md#storage-and-yahoos-agreement)).
- **FAN-94 is decided** and the FAN-99 cookie check passes: wire `ProjectionSource` in its own ticket.
- Card Benefits needs its Supabase projects back.
- The app becomes commercial (Vercel Hobby is non-commercial only) or grows well past the invited group.
- Background jobs become necessary.
- Agent calls cause Yahoo rate-limit errors, or Supabase adds custom scopes or audience-bound tokens (then require them on `/mcp`).
- Supabase or Yahoo change sign-in or Fantasy access terms.
