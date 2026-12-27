# Agent sign-in (Supabase OAuth server)

Use this to switch agent sign-in on in production, to check it, or to switch it off again. Agents (Claude, Muse, any MCP client) sign in as their user through Supabase Auth's OAuth 2.1 server and Pikachu's consent page; the design is in the [target state](../target-state.md#agent-sign-in) (FAN-172, built in FAN-173).

Switch it on only once the FAN-173 migration (`20261227000000_agent_tokens_read_nothing.sql`) is live in production: before it, an agent token would have a browser session's rights in the Data API. Check with the Deploy run of the merge commit, or the migration list in the Supabase dashboard.

## 1. Switch it on

In the production Supabase project, **Authentication → OAuth Server**:

| Setting | Value |
| --- | --- |
| Enable the OAuth 2.1 server | On |
| Authorization path | `/oauth/consent` |
| Allow dynamic client registration | On (Claude and Muse register themselves) |

**Authentication → URL Configuration → Site URL** must stay the app's origin (`APP_ORIGIN`, the same one sign-in uses): Supabase sends the user to Site URL + authorization path. Nothing else changes: no new Yahoo app or keys, no redirect allowlist entries (each agent registers its own redirect), and no Vercel variable.

Local stacks and CI already run with these settings, from `[auth.oauth_server]` in `supabase/config.toml`.

## 2. Check it

1. `https://<project-ref>.supabase.co/.well-known/oauth-authorization-server/auth/v1` answers JSON with a `registration_endpoint`.
2. `<APP_ORIGIN>/.well-known/oauth-protected-resource/mcp` answers JSON naming `<APP_ORIGIN>/mcp` and the project's `…/auth/v1`.
3. `curl -i -X POST <APP_ORIGIN>/mcp` answers 401 with `WWW-Authenticate: Bearer resource_metadata="…"`.
4. Add `<APP_ORIGIN>/mcp` as a custom connector in Claude (or MCP Inspector, in its proxy mode). It opens Pikachu's consent page; choose Allow. The connector connects and lists Pikachu's tools (none until FAN-174 is live).
5. Account → Agents lists the agent. Disconnect it: its next call answers 401.

## 3. Switch it off

Turn **Enable the OAuth 2.1 server** off. New agent sign-ins stop at once; agents already connected keep working until their access token expires (at most an hour), then can't refresh. To cut them off at once, each user disconnects them in Account → Agents.
