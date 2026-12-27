/**
 * What the user pastes into their agent to connect it. It works for agents that
 * can add an MCP server themselves and for those that can only point the user to
 * the right setting. Sign-in stays in the user's browser because an agent's own
 * browser isn't signed in to Pikachu.
 */
export function agentSetupPrompt(serverUrl: string): string {
  return `Connect yourself to Pikachu Basketball, my Yahoo Fantasy basketball app, so you can read my leagues.

It's a remote MCP server at ${serverUrl}
Transport: Streamable HTTP. Sign-in: OAuth (no API key).

If you can add a custom connector or MCP server yourself, add it now, named "Pikachu Basketball". If you can't, tell me exactly where to add it in your settings.

When sign-in starts, give me the link to open in my own browser. Don't open it yourself. I'll sign in with Yahoo if asked and choose Allow.

Then list the Pikachu tools to show it works.`;
}
