import { describe, expect, it } from "vitest";
import { agentSetupPrompt } from "../../../client/src/features/account/agent-setup-prompt";

describe("agentSetupPrompt", () => {
  const prompt = agentSetupPrompt("https://pikachu.example/mcp");

  it("gives the agent this app's address and how to connect to it", () => {
    expect(prompt).toContain("remote MCP server at https://pikachu.example/mcp\n");
    expect(prompt).toContain("Streamable HTTP");
    expect(prompt).toContain("OAuth (no API key)");
  });

  it("covers agents that can't add a connector, and keeps sign-in in the user's browser", () => {
    expect(prompt).toContain("If you can't, tell me exactly where to add it in your settings.");
    expect(prompt).toContain("give me the link to open in my own browser. Don't open it yourself.");
  });
});
