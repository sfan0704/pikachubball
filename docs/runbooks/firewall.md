# Request limit at the Vercel firewall

Use this when changing, pausing or checking the firewall rule that limits requests to the server, or when a user or agent reports `429 Too Many Requests` that the app itself didn't send.

## What is set

The production Vercel project (`pikachubball`) has one custom firewall rule, set on 2026-12-27 (FAN-199):

| Setting | Value |
| --- | --- |
| Name | `Server requests per IP (FAN-199)` |
| Matches | path starts with `/api/`, or is `/mcp`, or is `/.well-known/oauth-protected-resource/mcp` (everything the Express function serves; static files are not counted) |
| Limit | 300 requests per 60 seconds, fixed window |
| Counted by | client IP, across every serverless instance and region |
| Over the limit | `rate_limit`: Vercel answers `429` and the function never runs (it ran as `log` only from 2026-12-27 21:15 to 2026-12-28 15:01 UTC, and logged nothing) |

Creating the custom configuration also turned on Vercel's default managed rules (generic, remote execution, SQL injection, XSS) in `log` mode. They block nothing.

## Why these numbers

The app's own limits (`server/http/middleware/rate-limiter.ts` and `server/mcp/agent-call-limit.ts`) are counted in each instance's memory, so a burst spread across instances gets past them, and `POST /mcp` has no limit before sign-in. The firewall counts at the edge for every instance. It is a ceiling against floods, not the per-user limit; the app's limits stay as they are.

- Real traffic (Vercel request metrics, 2026-12-26 to 12-28): about 1,000 to 1,400 server requests a day in all. The busiest single IP in any minute made 114 (one browser opening Players and League); agents made at most 8.
- A browser user stays under the app's 60 data requests a minute plus a few session calls.
- An agent may make 30 tool calls a minute, about 3 requests each (~90 a minute). Meta Muse sends from many rotating `104.29.x` addresses, so its users seldom share one.
- The projections collector (FAN-191) calls once every 10 minutes from Supabase's timer (from Supabase's addresses, not GitHub's).

300 a minute leaves room for three busy agents or several browser users behind one shared address.

## Plan limits and cost

The Hobby plan allows one rate-limit rule (of three custom rules), a fixed window of 10 seconds to 10 minutes, IP or JA4 keys, and includes 1,000,000 allowed requests a month. Matched traffic is about 30,000 a month, so it costs nothing. A second rate-limit rule, a token bucket or a per-user key needs a paid plan.

## Check it

1. Vercel dashboard → project → **Firewall**: the rule is listed and active. Or read it with the Vercel MCP `get_firewall_config` (configVersion `active`).
2. Firewall → traffic, filtered to the rule: requests it logged or limited. Anything from a normal user or agent means the limit is too low.
3. `GET /api/health` answers 200, and an agent tool call (for example `list_leagues`) answers.

## Change or pause it

- **Change the numbers or paths:** edit the rule in the dashboard (Firewall → rule → Edit → Review → Publish), or with the Vercel MCP `update_firewall_config` (`rules.update` with the rule id). Update this page in the same pull request.
- **Back to watching only:** set the rule's rate-limit action to `log`.
- **Turn it off in an emergency:** set the rule inactive, or turn the firewall's custom rules off. Changes take effect within seconds and need no deploy.
