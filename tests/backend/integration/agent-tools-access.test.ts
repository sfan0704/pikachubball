import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_CLIENT_ID,
  AGENT_LEAGUE,
  buildAgentApp,
  callTool,
  startStandIn,
  type StandIn,
} from "../../support/agent-tools";
import { silentLogger } from "../../support/dependencies";
import { AGENT_TOOL_CALLS_PER_MINUTE } from "../../../server/mcp/agent-call-limit";

let standIn: StandIn;

beforeAll(async () => {
  standIn = await startStandIn();
});

afterAll(() => new Promise<void>((resolve) => standIn.server.close(() => resolve())));

beforeEach(() => standIn.scenario("ok"));

/** A league of someone else's, and a team in it. */
const OTHER_LEAGUE = "466.l.999999";

/** Each tool that names a league, called with another user's league. */
const LEAGUE_TOOLS: [string, Record<string, unknown>][] = [
  ["get_matchup", { leagueKey: OTHER_LEAGUE }],
  ["get_roster", { leagueKey: OTHER_LEAGUE }],
  ["search_players", { leagueKey: OTHER_LEAGUE }],
  ["get_player_games", { leagueKey: OTHER_LEAGUE, playerKeys: ["466.p.1"] }],
  ["get_standings", { leagueKey: OTHER_LEAGUE }],
  ["get_nba_schedule", { leagueKey: OTHER_LEAGUE }],
  ["get_draft_results", { leagueKey: OTHER_LEAGUE }],
];

describe("isolation", () => {
  it.each(LEAGUE_TOOLS)(
    "%s refuses another user's league without calling Yahoo",
    async (tool, args) => {
      const { app, storage } = buildAgentApp(standIn);
      const { isError, body } = await callTool(app, tool, args);

      expect(isError).toBe(true);
      expect(body).toMatchObject({ code: "FORBIDDEN", requestId: expect.any(String) });
      expect(body.message).toContain("list_leagues");
      expect(storage.ownsLeague).toHaveBeenCalledWith(OTHER_LEAGUE);
      expect(await standIn.requests()).toEqual([]);
    }
  );

  it.each(["get_matchup", "get_roster"])("%s refuses a team of another league", async (tool) => {
    const { app } = buildAgentApp(standIn);
    const { body } = await callTool(app, tool, {
      leagueKey: AGENT_LEAGUE,
      teamKey: `${OTHER_LEAGUE}.t.1`,
    });
    expect(body.code).toBe("FORBIDDEN");
    expect(await standIn.requests()).toEqual([]);
  });

  it("list_leagues leaves out leagues Yahoo lists that the user's checks don't allow", async () => {
    const { app } = buildAgentApp(standIn, { leagues: [] });
    const { isError, body } = await callTool(app, "list_leagues");
    expect(isError).toBe(false);
    expect(body.leagues).toEqual([]);
  });
});

describe("errors", () => {
  it("tells the agent to have the user sign in at Pikachu when Yahoo's sign-in has expired", async () => {
    await standIn.scenario("unauthorized");
    const { app } = buildAgentApp(standIn, { refreshToken: "revoked" });
    const { isError, body } = await callTool(app, "get_standings", { leagueKey: AGENT_LEAGUE });

    expect(isError).toBe(true);
    expect(body).toMatchObject({
      code: "YAHOO_RECONNECT_REQUIRED",
      message:
        "Pikachu's Yahoo sign-in for you has expired. Sign in again at https://basketball.example.test, then ask again.",
    });
  });

  it("says Yahoo isn't responding", async () => {
    await standIn.scenario("unavailable");
    const { app } = buildAgentApp(standIn);
    const { body } = await callTool(app, "get_standings", {
      leagueKey: AGENT_LEAGUE,
      scope: "current",
    });
    expect(body).toMatchObject({ code: "YAHOO_UNAVAILABLE" });
  });

  it("says when Yahoo is limiting calls, with when to retry", async () => {
    await standIn.scenario("rate-limit");
    const { app } = buildAgentApp(standIn);
    const { body } = await callTool(app, "get_standings", {
      leagueKey: AGENT_LEAGUE,
      scope: "current",
    });
    expect(body).toMatchObject({ code: "YAHOO_RATE_LIMITED", retryAfterSeconds: 1 });
  });
});

describe("agent limit and logs", () => {
  it(`allows ${AGENT_TOOL_CALLS_PER_MINUTE} tool calls a minute per user, then says when to retry`, async () => {
    const { app, clock } = buildAgentApp(standIn);
    for (let call = 0; call < AGENT_TOOL_CALLS_PER_MINUTE; call++) {
      expect((await callTool(app, "list_leagues")).isError).toBe(false);
    }
    const limited = await callTool(app, "list_leagues");
    expect(limited.body).toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: 60 });

    clock.advance(60_000);
    expect((await callTool(app, "list_leagues")).isError).toBe(false);
  });

  it("writes one line per tool call with no tokens or Yahoo bodies", async () => {
    const lines: unknown[][] = [];
    const logger = { ...silentLogger, info: vi.fn((...line: unknown[]) => lines.push(line)) };
    logger.child = () => logger;
    const { app } = buildAgentApp(standIn, { logger });
    await callTool(app, "get_roster", { leagueKey: AGENT_LEAGUE });

    const toolLines = lines.filter(([message]) => message === "tool call");
    expect(toolLines).toEqual([
      [
        "tool call",
        {
          tool: "get_roster",
          agentClientId: AGENT_CLIENT_ID,
          userId: "user-1",
          durationMs: 0,
          yahooCalls: 5,
          code: "OK",
        },
      ],
    ]);
    const written = JSON.stringify(lines);
    expect(written).not.toContain("agent-token");
    expect(written).not.toContain("local-access");
    expect(written).not.toContain("player_key");
  });
});
