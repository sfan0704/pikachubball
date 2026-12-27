# Target state changelog

One line per change to [the target state](target-state.md): the date, what changed, and the pull request. The reasoning is in the pull request.

- 2026-11-21 · Leaving doesn't sign back in as the same Yahoo account: sign-in sends `prompt=login`, and disconnect ends the session like account deletion; both removals report their result on the sign-in page · FAN-160 (PR pending)
- 2026-11-16 · Browser tests run at a fixed moment: the local server's clock is fixed by `LOCAL_FIXED_TIME` and the page's clock starts at the same time, so results no longer depend on the weekday · FAN-159 (PR pending)
- 2026-11-15 · Responsive layout: two breakpoints (768 and 1100 px) declared once in the Tailwind theme; from 768 px the screen tabs move into a one-bar header and content is centred at most 1280 px wide; one `ScreenNav`, placed by CSS · FAN-150 (PR pending)
- 2026-11-15 · Matchup and Players follow the league's categories: player stat lines are keyed by Yahoo stat id with makes and attempts apart, team tables carry each category's value by stat id instead of fixed nine-category totals, more than nine categories lay out in equal rows, and Players' first page reads the current week's table (D1) for the categories · FAN-146 (PR pending)
- 2026-11-14 · League maths: all-play (weekly and season, method A), win-% ranks and luck as pure functions over the league's own categories · FAN-140 (PR pending)
- 2026-11-12 · League is the board alone: the Heatmap, Matchup, Compare and Roster tabs, the rankings-table fallback and the roster endpoint are gone, and Account (disconnect, delete) opens from the header · FAN-124 (PR pending)
- 2026-11-12 · A team-days range endpoint: Matchup Week reads each team's days before today in one request and today on its own, 6 requests instead of 16 for the same Yahoo calls; a range takes the shortest freshness class among its dates · FAN-120 (PR pending)
- 2026-11-12 · Players on in production; the load test counts the Players views' Yahoo calls, and the stand-in's league schedule completes in 3 pages · FAN-119 (PR pending)
- 2026-11-12 · A protected request makes one Supabase call before Yahoo: no auth-server user lookup, and one RPC checks the session and reads the Yahoo identity, league ownership and tokens · FAN-121 (PR pending)
- 2026-11-11 · Matchup and League on in production; the load test counts the daily-stats views' Yahoo calls through the Yahoo source against the stand-in (`LOCAL_DAILY_STATS=standin`); Matchup Week costs 16 calls, the popover reads D2 · FAN-116 (PR pending)
- 2026-11-11 · Players filters by NBA team, schedule and games left on the page shown, since Yahoo's player list can't; its first page also reads the scoring weeks (D10) for games left · FAN-110 (PR pending)
- 2026-11-11 · Game logs (D3) carry the player's line in each game, so the shared player detail shows today, yesterday and the week for rostered and available players alike · FAN-105 (PR pending)
- 2026-11-11 · The freshness policy times every dataset query, including the team table (current week and season Live, earlier weeks Settled) and rosters (Recent); a lint rule keeps query timers in the API module · FAN-108 (PR pending)
- 2026-11-11 · The season team table carries each team's official W–L–T from Yahoo's standings, for the League board · FAN-106 (PR pending)
- 2026-11-11 · The league schedule (D6) starts yesterday (US Eastern), so tonight in every US time zone is in it; tonight, tomorrow, back-to-back and games left this week are pure functions in shared/domain · FAN-118
- 2026-11-11 · Daily-stats URLs (`matchup/<day>`, `players`, League keeps `<scope>`) and the three feature switches in `GET /api/me` · FAN-103 (PR pending)
- 2026-11-09 · Daily stats: Matchup, Players and League read live from the Yahoo Fantasy API through one endpoint per dataset, combined in the browser; per-viewer live polling; no stored Yahoo data; one freshness policy (Live, Recent, Daily, Settled) applied by the client; projections slot off by default · #154 (FAN-97)
- 2026-11-03 · A failed request's log line carries its error code and, for an unreadable Yahoo response, the failing schema paths (no values) · FAN-86 (PR pending)
- 2026-10-21 · Every deploy checks the Yahoo sign-in provider and the Vercel variable scopes after its smoke check, with the database password and Vercel token it already holds; Auth's site URL and redirect allowlist stay a manual check (no Supabase access token) · CAR-100 (PR pending)
- 2026-10-20 · Optional read-only Vercel metadata acquisition checks project/team identity and saves only variable names and scopes, without decryption or deployment authority · #115
- 2026-10-19 · A deploy without a merge starts by re-running CI on `main`'s newest commit (a fresh *Deploy* run with current secrets), not by re-running an old *Deploy* run · CAR-142 (PR pending)
- 2026-10-19 · Deploy on merge: pull requests run checks only (plus a migration order check); when CI passes on a `main` commit, the Deploy workflow checks drift, migrates and deploys that exact commit with the Vercel CLI. No `production` branch, deploy key, approval or manual release · CAR-140 (PR pending)
- 2026-10-14 · Failed production smoke checks link the recovery runbook; the owner manually restores the last verified good deployment, and automation never changes production traffic · CAR-100 (PR pending)

- 2026-10-07 · First agreed version, moved into the repository from Notion · #16
- 2026-10-07 · Key rotation is configured with `ENCRYPTION_KEY_VERSION` · #27
- 2026-10-08 · Runbooks live in `docs/runbooks/`; reference docs in `docs/reference/` · #35
- 2026-10-10 · The user's leagues come from the teams and leagues calls together, with the league status rules · #83
- 2026-10-10 · At rollover, the leagues are rechecked at most once a day while Yahoo lists only finished ones · #84
- 2026-10-10 · `user_leagues` stores a status (preseason, active or finished) instead of only whether a league is finished · #89
- 2026-10-11 · The weekly keep-alive and schema dump run unattended as a `maintenance` database role that reads no rows · #96
- 2026-10-11 · Define remote worker lifecycle and authority; distinguish pending hosted delivery from verified state and the owner-only HTTPS exception · #93
- 2026-10-12 · A review environment (the build, a throwaway stack, synthetic users and the stand-in on the CI runner or worker) for seeing changes working; Vercel previews stay build-only · #101

- 2026-10-14 · Protected requests verify the caller’s active Supabase session to reject copied cookies immediately after logout; migrate before deploying the code · #108 (CAR-132)
- 2026-10-19 · No hosted dev; one baseline migration; releases check prod for drift and migrate with the database password only, with project refs written in the workflows · CAR-138 (PR pending)
- 2026-11-12 · Yahoo date stats send `-` before tip-off too: a `-` line whose game log has a scheduled or live game that date is not yet played · FAN-123
- 2026-11-12 · Players matches the mockup: filters in a sheet, a sort menu over the page shown, Last 7 and Last 30 coloured against the season average (the page's season totals are read too) · FAN-128
- 2026-11-12 · The app shell follows the FAN-88 mockup: a compact header (league switcher, period, freshness line, Account with theme and sign-out) and a bottom tab bar · FAN-125
- 2026-11-14 · CI fails on a high or critical advisory in a production dependency (`npm audit --omit=dev`); test-only packages move to devDependencies · FAN-137
- 2026-11-14 · Lint fails on code smells (sonarjs) and every client and server file has its own coverage floor, with an exception list that only shrinks · FAN-137
- 2026-11-14 · Categories are league settings read from Yahoo, each counting or a ratio; a category the app can't build loads as unavailable instead of the league being refused · FAN-145
- 2026-11-14 · Season totals read every week's table so far (one scope request a week, finished weeks Settled) for all-play and luck; any failed week withholds them all · FAN-141
- 2026-11-15 · League is a Standings | Categories bar: standings by the official record with all-play and luck, a rank grid over the league's own categories, and the view, sort and category in the URL; the rank tiles and the rank-sum Overall order are gone · FAN-142
- 2026-11-15 · The breakpoints are also CSS variables (`@theme static`), and one `useBreakpoint` hook reads them for the choices CSS can't make, such as a sheet or a panel · FAN-152
- 2026-11-16 · Screens at every width: one component per part, details content shown as a sheet, drawer or panel by width, a default pick that isn't written anywhere, and the same requests at every width, as built by FAN-150 to FAN-154 · FAN-155
- 2026-12-09 · Players fills a filtered page with up to 25 matches from as many of Yahoo's pages as it takes, at most 8 (200 players) per page shown, instead of showing each Yahoo page's few matches · FAN-166
- 2026-12-13 · Account offers Sign out and one "Delete my data" (`DELETE /api/me`); Disconnect Yahoo and `DELETE /api/me/yahoo` are gone · FAN-167
- 2026-12-13 · The theme switch is an icon in the header; Account is a small menu (Sign out, Delete my data) at every width, and Delete my data confirms in a small dialog · FAN-168
- 2026-12-22 · Finished weeks a team sat players (games under 70% of the week's league median, or unknown) are left out of all-play, luck and that week's category ranks; the official record and place never change · FAN-170
- 2026-12-23 · League adds a per-game power ranking: all-play with counting stats per game played, a sortable Per game column (`?sort=per-game`), and a 2×2 team strip; desktop League cards go 6/6/4 · FAN-171
- 2026-12-26 · Players cards show Yahoo's rank for the list's sort (season so far, or pre-draft overall) above rostered %, and nothing when Yahoo has none; the player list asks Yahoo for `out=ownership,percent_owned,ranks` in its one call · FAN-149
- 2026-12-26 · The header has two lines at every width: an app bar (league, tabs, theme, Account) that is the same on every screen, and a screen line (period, freshness); freshness copy shortened · FAN-158
- 2026-12-27 · Agent connector: a read-only MCP server at `/mcp` (stateless Streamable HTTP) with six Yahoo tools; agents sign in through Supabase Auth's OAuth 2.1 server and Pikachu's consent page, with tokens that work only on `/mcp` and are read-only in the database; Agents in the Account menu; personal tokens only as an unbuilt fallback · FAN-172
- 2026-12-27 · Agent sign-in built: consent page returns to itself after Yahoo sign-in (return path in a short HttpOnly cookie); `rotate_yahoo_tokens` runs with the owner's rights and needs a live session; the server reads league ownership and tokens only through `load_request_access`; Supabase ignores `resource`, so no audience check; consent and Agents-list routes get their own 30-a-minute per-user limit · FAN-173
- 2026-12-27 · Agent tools built: the six Yahoo tools on `/mcp`, each with the league check before any Yahoo call, a 30-a-minute per-user agent limit and one log line per call; the user's team comes from Yahoo's team list; League period maths and the Players page filler move to `shared/domain`; `list_leagues` gives categories only for leagues not finished · FAN-174
