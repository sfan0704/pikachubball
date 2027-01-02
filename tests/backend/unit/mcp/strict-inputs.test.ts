import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AgentCallLimit } from "../../../../server/mcp/agent-call-limit";
import { defineTool, runTool, type AgentToolDependencies } from "../../../../server/mcp/agent-tool";
import { createMcpServer } from "../../../../server/mcp/mcp-endpoint";
import type { RequestContext } from "../../../../server/http/request-context";
import { silentLogger } from "../../../support/dependencies";

/** A signed-in agent request; no tool body gets far enough to need Yahoo. */
function request(): RequestContext {
  return {
    requestId: "req-1",
    logger: { ...silentLogger, error: vi.fn() },
    yahooCalls: { count: 0 },
    failure: {},
    user: { userId: "user-1", yahooGuid: "g", displayName: null, email: null },
    features: ["agent_connector"],
    storage: {} as RequestContext["storage"],
    clock: { now: () => 0 },
    agentClientId: "client-1",
    yahooClient: async () => {
      throw new Error("no Yahoo in this test");
    },
  } as unknown as RequestContext;
}

/** Dependencies with the owner's projection tools configured, so all 17 list. */
const dependencies: AgentToolDependencies = {
  appOrigin: "https://basketball.example.test",
  callLimit: new AgentCallLimit(() => 0),
  createFantasyDataSource: () => ({}) as never,
  createDailyStatsSource: null,
  projections: {
    ownerUserId: "user-1",
    source: {} as never,
    callLimit: new AgentCallLimit(() => 0),
    check: { run: async () => ({}) as never },
  },
};

/** A real SDK client talking to the real server over an in-memory transport. */
async function connectedClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(request(), dependencies);
  const client = new Client({ name: "strict-inputs-test", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

/** The text of a tool result, whatever shape the SDK returned. */
function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = result.content as { type: string; text?: string }[];
  return content.map((part) => part.text ?? "").join("\n");
}

describe("unknown MCP tool input fields (FAN-259)", () => {
  it("refuses a misspelled optional field by name instead of running with defaults", async () => {
    const client = await connectedClient();
    const result = await client.callTool({
      name: "get_nba_schedule",
      arguments: { leagueKey: "466.l.100000", form: "2027-01-03" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Unrecognized key: "form"');
  });

  it("refuses a stray key on an empty-input tool", async () => {
    const client = await connectedClient();
    const result = await client.callTool({
      name: "list_leagues",
      arguments: { leagueKey: "466.l.100000" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Unrecognized key: "leagueKey"');
  });

  it("refuses a typo'd extra key inside a nested keeperPrices item", async () => {
    const client = await connectedClient();
    const result = await client.callTool({
      name: "evaluate_trade",
      arguments: {
        leagueKey: "466.l.100000",
        otherTeamKey: "466.l.100000.t.4",
        give: ["466.p.1"],
        get: ["466.p.2"],
        keeperPrices: [{ playerKey: "466.p.1", price: 5, prce: 5 }],
      },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Unrecognized key: "prce"');
  });

  it("still lists all 17 tools, each refusing additional properties", async () => {
    const client = await connectedClient();
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(17);
    for (const tool of tools) {
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
  });

  it("lets a valid call through to the tool instead of refusing its fields", async () => {
    const client = await connectedClient();
    const result = await client.callTool({
      name: "get_nba_schedule",
      arguments: { leagueKey: "466.l.100000", from: "2027-01-03" },
    });
    // The fake storage fails downstream; what matters is the fields were accepted.
    expect(textOf(result)).not.toContain("Unrecognized key");
  });

  it("refuses an unknown key when runTool is called directly, without the SDK", async () => {
    const run = vi.fn(async () => ({ ok: true }));
    const tool = defineTool({
      name: "t",
      title: "t",
      description: "t",
      input: { n: z.number().optional() },
      run,
    });
    const result = await runTool(tool, { n: 1, m: 2 }, request(), dependencies);
    expect(result.isError).toBe(true);
    expect(run).not.toHaveBeenCalled();
  });
});
