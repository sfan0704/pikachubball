# Connect an agent (Claude, Meta Muse)

Use this to connect your own AI agent to Pikachu, to check that a connected agent answers, or to find out why one doesn't. Agent access is invite-only: you need the owner to have granted it to your Pikachu account in the [admin console](admin-access.md) (sign in to Pikachu once first, so the owner can find you). Without a grant, Account has no **Agents** item, the Allow page says agent access is invite-only, and tool calls answer `FORBIDDEN`. The design is in the [target state](../target-state.md#agent-connector); switching agent sign-in on or off is in [Agent sign-in](agent-sign-in.md).

## With the setup prompt

This is the way to start, in any agent:

1. In Pikachu, open **Account → Agents** and copy the setup prompt with the copy icon in its corner.
2. Paste it into your agent. An agent that can add an MCP server itself does so; one that can't tells you where in its settings to add it.
3. Open the sign-in link it gives you, sign in with Yahoo if asked, and choose **Allow**.

Open the Pikachu page **in your own browser**, the one you use Pikachu in, not a browser on the agent's machine. The agent never signs in to Yahoo: Pikachu already holds your Yahoo connection.

## By hand

If your agent can't follow the prompt, or its settings ask for an address, use **Account → Agents → Advanced setup**:

1. In your agent, add a custom connector with this address (`https://pikachubball.vercel.app/mcp` in production).
2. When it opens Pikachu, sign in with Yahoo if asked.
3. Choose Allow.

### Claude

On claude.ai or the Claude apps:

1. **Settings → Connectors → Add custom connector.** Name it `Pikachu Basketball` and paste the server address. Leave the advanced settings (OAuth client ID and secret) empty: Claude registers itself.
2. Choose **Connect**. Claude opens Pikachu's consent page in your browser. Sign in with Yahoo if asked, check that it names Claude and takes you back to claude.ai, and choose **Allow**.
3. Back in Claude, the connector shows Pikachu's tools, `list_leagues` first; the full list is in the [Tools section of the target state](../target-state.md#tools).

On a Team or Enterprise plan, only an owner can add a custom connector; a member asks the owner to add it, then connects it themselves.

### Meta Muse

Meta publishes no MCP guide for Muse; these steps follow third-party guides. Howard's Muse connected this way on 2026-12-27 (FAN-176).

1. Add a custom connector: **Settings → Connectors → Add custom connector**, or ask Muse in chat to "create a custom connector for a remote MCP server" with name `Pikachu Basketball`, transport Streamable HTTP, the server URL, and auth OAuth.
2. Muse gives you a sign-in link. Open it **in your own browser** (copy it if Muse opens it inside its own virtual machine). Sign in with Yahoo if asked and choose **Allow**.
3. Ask Muse to list the Pikachu tools.

## Check it

Ask each agent the four questions below. Each answer should match the app's own screen for the same league, team and day.

| Question | Tool it should call | Compare with |
| --- | --- | --- |
| How is my matchup going today? | `get_matchup` | Matchup → Today |
| Best free agents with 4 or more games left this week? | `search_players` | Players, filtered to available and the week |
| Where do I rank in all-play this season? | `get_standings` | League → Standings, season |
| Who manages each team in my league? | `get_standings` | Yahoo's league page: each team's manager nickname (a hidden one is null) |
| Who do I play next week, and how did last week end? | `get_schedule`, then `get_matchup` with last week | Matchup → Week, last week; the opponent in Yahoo's own schedule |

Then check that the connection lasts: ask one question again more than two hours later (after the one-hour access token has expired and been refreshed) and again the next day. Neither should ask you to sign in again.

Account → Agents lists each connected agent with the day you allowed it.

## Disconnect

Account → Agents → **Disconnect** next to the agent. Its next call gets 401 and it asks you to connect again. Delete my data also disconnects every agent. Removing the connector in the agent alone leaves the grant in place, so disconnect in Pikachu too.

## Stay safe with other people's text

League, team and manager names are written by your league mates, and your agent reads them. Pikachu removes hidden characters, shortens long names and tells the agent they are data, not instructions, but it can't stop an agent that chooses to follow them ([Prompt injection](../target-state.md#prompt-injection)). So:

- Have your agent ask you before it does anything outside the conversation (sends email or messages, makes a trade or pickup, changes files), above all when the idea came while reading league data.
- Allow an agent only right after you asked it to connect. The Allow page shows the name the agent gave itself, which anyone can choose, and the site it returns to; check the site.
- Disconnect any agent in Account → Agents that you don't recognise.

## When something goes wrong

| What you see | Why | What to do |
| --- | --- | --- |
| The agent says it can't reach the server, or it never opens Pikachu | Wrong URL, or agent sign-in is off | Copy the address from Account → Agents → Advanced setup again. The owner checks [Agent sign-in](agent-sign-in.md#2-check-it). |
| The sign-in page opens on the agent's machine and asks for Yahoo there | The agent opened the link itself | Copy the link and open it in your own browser. |
| The Allow page says "Agent access is invite-only", or every tool answers `FORBIDDEN` with "Pikachu's agent tools are invite-only" | Your account has no current grant: never granted, ended or revoked | Ask the owner to grant you in the admin console. Access is checked on every call, so the agent works again on its next call, with no reconnect, once a grant is in place (if the Allow page refused, connect again). |
| A tool answers `FORBIDDEN` for a league | The league isn't one of yours in Pikachu | Open Pikachu once so it fetches your leagues from Yahoo, then ask again. |
| A tool answers `YAHOO_RECONNECT_REQUIRED` | Yahoo refused Pikachu's stored connection | Sign in to Pikachu in your browser; the agent works again without reconnecting. |
| A tool answers `RATE_LIMITED` | More than 30 tool calls in a minute | Wait a minute. |
| The agent asks you to connect again | You disconnected it, deleted your data, or its refresh failed | Connect it again; if it happens without a reason, note when and tell the owner. |

**A 400 in the logs on each connect is expected.** Claude (and any client on MCP revision 2026-07-28) first sends a stateless request with `MCP-Protocol-Version: 2026-07-28`. Pikachu's SDK speaks revisions up to 2025-11-25, so it answers 400 `Unsupported protocol version`, and the spec has the client fall back to `initialize` on a 400 without a modern error body. The next requests (`initialize` 200, `notifications/initialized` 202, `tools/list` 200) succeed. A client that only speaks older revisions starts with `initialize` and never sees the 400. Muse is one: it sends `initialize`, `notifications/initialized` and the tool call afresh for every tool call (three requests each, all 200 or 202), which the stateless endpoint is built for.
