import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AgentCallLimit } from "../../../../server/mcp/agent-call-limit";
import { defineTool, runTool } from "../../../../server/mcp/agent-tool";
import type { RequestContext } from "../../../../server/http/request-context";
import { findOwnTeamKey } from "../../../../server/services/leagues-service";
import { silentLogger } from "../../../support/dependencies";

function request(): RequestContext {
  return {
    requestId: "req-1",
    logger: { ...silentLogger, error: vi.fn() },
    yahooCalls: { count: 0 },
    failure: {},
    user: { userId: "user-1", yahooGuid: "g", displayName: null, email: null },
    storage: {} as RequestContext["storage"],
    clock: { now: () => 0 },
    agentClientId: "client-1",
    yahooClient: async () => {
      throw new Error("no Yahoo in this test");
    },
  } as unknown as RequestContext;
}

const dependencies = {
  appOrigin: "https://basketball.example.test",
  callLimit: new AgentCallLimit(() => 0),
  createFantasyDataSource: () => ({}) as never,
  createDailyStatsSource: null,
};

async function failureOf(run: () => Promise<object>, input: unknown = {}) {
  const tool = defineTool({
    name: "t",
    title: "t",
    description: "t",
    input: { n: z.number().optional() },
    run,
  });
  const context = request();
  const result = await runTool(tool, input, context, dependencies);
  return { result, body: JSON.parse((result.content[0] as { text: string }).text), context };
}

describe("a tool call that fails", () => {
  it("hides an unexpected error behind INTERNAL_ERROR with the request id, and logs it", async () => {
    const { result, body, context } = await failureOf(async () => {
      throw new Error("database password is hunter2");
    });
    expect(result.isError).toBe(true);
    expect(body).toEqual({
      code: "INTERNAL_ERROR",
      message: "Something failed on Pikachu's side (request req-1).",
      requestId: "req-1",
    });
    expect(context.logger.error).toHaveBeenCalled();
  });

  it("answers VALIDATION_ERROR with the field for input the schema refuses", async () => {
    const { body } = await failureOf(async () => ({}), { n: "seven" });
    expect(body).toMatchObject({ code: "VALIDATION_ERROR", details: [{ path: "n" }] });
  });

  it("answers NOT_FOUND where no daily-stats source is wired", async () => {
    const tool = defineTool({
      name: "d",
      title: "d",
      description: "d",
      input: {},
      run: async (_input, context) => context.dailyStats(),
    });
    const result = await runTool(tool, {}, request(), dependencies);
    expect(JSON.parse((result.content[0] as { text: string }).text)).toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("the user's own team", () => {
  it("is FORBIDDEN when Yahoo lists no team of theirs in the league", async () => {
    const leagues = { listLeagues: async () => [] };
    await expect(findOwnTeamKey(leagues as never, "466.l.1")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
