import { readFileSync } from "node:fs";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_LEAGUE,
  AGENT_TEAM,
  buildAgentApp,
  callTool,
  startStandIn,
  type StandIn,
} from "../../support/agent-tools";
import { silentLogger } from "../../support/dependencies";
import { PROJECTION_CALLS_PER_MINUTE } from "../../../server/mcp/projection-values";

const CSV = readFileSync("tests/backend/fixtures/basketball-monster/daily-projections.csv", "utf8");

/** A fetch that answers the made-up daily file, counting calls. */
function csvFetch(
  body = CSV,
  init: ConstructorParameters<typeof Response>[1] = { headers: { "content-type": "text/csv" } }
) {
  return vi.fn(async () => new Response(body, init)) as unknown as typeof fetch & {
    mock: { calls: unknown[][] };
  };
}

let standIn: StandIn;

beforeAll(async () => {
  standIn = await startStandIn();
});

afterAll(() => new Promise<void>((resolve) => standIn.server.close(() => resolve())));

beforeEach(() => standIn.scenario("ok"));

async function toolNames(app: ReturnType<typeof buildAgentApp>["app"]): Promise<string[]> {
  const response = await request(app)
    .post("/mcp")
    .set("Accept", "application/json, text/event-stream")
    .set("Authorization", "Bearer agent-token")
    .send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  return (response.body.result.tools as { name: string }[]).map((tool) => tool.name);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tool results are read as loose JSON
type Player = Record<string, any>;

function playerNamed(body: Record<string, unknown>, name: string): Player {
  const found = (body.players as Player[]).find((player) => player.name === name);
  if (found === undefined) {
    throw new Error(`No ${name} in the result`);
  }
  return found;
}

describe("only the owner", () => {
  it("lists the projection tools for the owner's agent", async () => {
    const { app } = buildAgentApp(standIn, { projections: { fetch: csvFetch() } });
    const names = await toolNames(app);
    expect(names.filter((name) => name.includes("project"))).toEqual([
      "get_projections",
      "get_projection_history",
    ]);
  });

  it.each([
    ["another user", { fetch: csvFetch(), ownerUserId: "someone-else" }],
    ["no configuration", undefined],
  ])("hides them and refuses a call for %s, without reading the file", async (_, projections) => {
    const { app } = buildAgentApp(standIn, { projections });
    const names = await toolNames(app);
    expect(names).not.toContain("get_projections");
    expect(names).not.toContain("get_projection_history");

    const { isError, body } = await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE });
    expect(isError).toBe(true);
    expect(JSON.stringify(body)).toContain("not found");
    expect(projections?.fetch.mock.calls ?? []).toEqual([]);
  });
});

describe("get_projections", () => {
  it("projects the user's roster tonight, matching names across accents and suffixes", async () => {
    const fetch = csvFetch();
    const { app } = buildAgentApp(standIn, { projections: { fetch } });
    const { isError, body } = await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE });

    expect(isError).toBe(false);
    expect(fetch.mock.calls).toHaveLength(1);
    expect(body).toMatchObject({
      source: "Yahoo Fantasy + Basketball Monster",
      teamKey: AGENT_TEAM,
      date: "2026-11-11",
      period: "tonight",
    });
    const schroder = playerNamed(body, "Dennis Schröder");
    expect(schroder).toMatchObject({
      nbaTeam: "CHA",
      selectedPosition: expect.any(String),
      starting: true,
      match: { status: "matched", basketballMonsterName: "Dennis Schroder" },
      tonight: { plays: true, minutes: 28.5, opponent: "@BOS", injury: null },
    });
    expect(schroder.tonight.stats).toMatchObject({
      "12": { value: 14.2 },
      "10": { value: 1.8 },
      "5": { value: 5.2 / 11.5, numerator: 5.2, denominator: 11.5 },
      "8": { value: 2.4 / 2.8, numerator: 2.4, denominator: 2.8 },
    });
    expect(playerNamed(body, "Robert Williams III").match.status).toBe("matched");
    expect(playerNamed(body, "Kawhi Leonard").tonight).toMatchObject({
      plays: false,
      injury: "Out",
      stats: {
        "12": { value: 0 },
        "5": { value: null, reason: "no-projected-attempts" },
        "8": { value: null, reason: "no-projected-attempts" },
      },
    });
    expect(body).not.toHaveProperty("players.0.restOfWeek");
  });

  it("flags players it can't project instead of dropping them", async () => {
    const { app } = buildAgentApp(standIn, { projections: { fetch: csvFetch() } });
    const { body } = await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE });

    expect(body.players).toHaveLength(15);
    expect(playerNamed(body, "Jalen Suggs")).toMatchObject({
      match: {
        status: "unmatched",
        candidates: [
          { name: "Jalen Suggs", nbaTeam: "SAC" },
          { name: "Jalen Suggs", nbaTeam: "BKN" },
        ],
      },
      tonight: { value: null, reason: "unmatched" },
    });
    expect(playerNamed(body, "Zach Edey")).toMatchObject({
      match: { status: "unmatched", candidates: [] },
      tonight: { value: null, reason: "not-in-basketball-monster" },
    });
  });

  it("projects listed players and says rest of week has no per-game source", async () => {
    const { app } = buildAgentApp(standIn, { projections: { fetch: csvFetch() } });
    const { isError, body } = await callTool(app, "get_projections", {
      leagueKey: AGENT_LEAGUE,
      playerKeys: ["466.p.1105642"],
      period: "restOfWeek",
    });

    expect(isError).toBe(false);
    expect(body.teamKey).toBeNull();
    expect(body.players).toEqual([
      expect.objectContaining({
        playerKey: "466.p.1105642",
        name: "Karl-Anthony Towns",
        nbaTeam: "NYK",
        match: { status: "matched", basketballMonsterName: "Karl Anthony Towns" },
        restOfWeek: { value: null, reason: "no-per-game-source" },
      }),
    ]);
    expect(body.players).not.toHaveProperty("0.selectedPosition");
  });

  it.each([
    [{ teamKey: AGENT_TEAM, playerKeys: ["466.p.1105642"] }, "not both"],
    [{ playerKeys: ["999.p.1"] }, "466.p."],
    [{ view: "matchup", playerKeys: ["466.p.1105642"] }, "view matchup doesn't take playerKeys"],
    [{ view: "matchup", period: "tonight" }, "view matchup doesn't take period"],
  ])("refuses %o", async (args, message) => {
    const fetch = csvFetch();
    const { app } = buildAgentApp(standIn, { projections: { fetch } });
    const { body } = await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE, ...args });
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.message).toContain(message);
    expect(fetch.mock.calls).toEqual([]);
  });

  it("refuses another user's league before reading Yahoo or the file", async () => {
    const fetch = csvFetch();
    const { app } = buildAgentApp(standIn, { projections: { fetch } });
    const { body } = await callTool(app, "get_projections", { leagueKey: "466.l.999999" });
    expect(body.code).toBe("FORBIDDEN");
    expect(fetch.mock.calls).toEqual([]);
    expect(await standIn.requests()).toEqual([]);
  });
});

describe("get_projections, view matchup", () => {
  /** Tonight's projected points of the starters the made-up file matches (Edey has no row). */
  const STARTERS_POINTS = 14.2 + 8.3 + 17.6 + 20.1 + 19.4 + 0 + 9.0 + 7.1 + 11.5;

  it("adds tonight's projections for starters still to play to what each team has counted", async () => {
    const { app } = buildAgentApp(standIn, { projections: { fetch: csvFetch() } });
    const { isError, body } = await callTool(app, "get_projections", {
      leagueKey: AGENT_LEAGUE,
      view: "matchup",
    });

    expect(isError).toBe(false);
    const team = body.team as Player;
    const points = team.byCategory["12"];
    expect(points.projectedTonight.value).toBeCloseTo(STARTERS_POINTS);
    expect(points.expectedAfterTonight.value).toBeCloseTo(
      points.countedSoFar.value + STARTERS_POINTS
    );
    expect(points.expectedFinal).toEqual({ value: null, reason: "no-per-game-source" });
    const fieldGoals = team.byCategory["5"].projectedTonight;
    expect(fieldGoals.value).toBeCloseTo(fieldGoals.numerator / fieldGoals.denominator);
    expect(team.unprojectedPlayers).toEqual([
      { playerKey: "466.p.1110287", name: "Zach Edey", reason: "not-in-basketball-monster" },
    ]);
    expect((body.opponent as Player).teamKey).toBe("466.l.100000.t.8");
    expect(body.matchup).toMatchObject({
      expectedScoreAfterTonight: expect.any(Object),
      byCategory: { "12": { expectedWinner: { value: null, reason: "no-per-game-source" } } },
    });
  });

  it("expects the final on the week's last day, for a team asked by key", async () => {
    const { app, clock } = buildAgentApp(standIn, { projections: { fetch: csvFetch() } });
    clock.advance(4 * 24 * 60 * 60 * 1000);
    const { isError, body } = await callTool(app, "get_projections", {
      leagueKey: AGENT_LEAGUE,
      view: "matchup",
      teamKey: "466.l.100000.t.8",
    });

    expect(isError).toBe(false);
    expect(body).toMatchObject({ date: "2026-11-15", week: { end: "2026-11-15" } });
    const points = (body.team as Player).byCategory["12"];
    expect(points.expectedFinal).toEqual(points.expectedAfterTonight);
    expect((body.opponent as Player).teamKey).toBe(AGENT_TEAM);
    const winner = (body.matchup as Player).byCategory["12"].expectedWinner;
    expect(["mine", "theirs", "tied", "unknown"]).toContain(winner);
  });
});

describe("errors, limits and logs", () => {
  it.each([
    [
      "a redirect",
      csvFetch("", { status: 302, headers: { location: "/default.aspx" } }),
      "PROJECTIONS_LINK_REJECTED",
    ],
    [
      "an HTML page",
      csvFetch("<html></html>", { headers: { "content-type": "text/html" } }),
      "PROJECTIONS_LINK_REJECTED",
    ],
    ["a server error", csvFetch("", { status: 503 }), "PROJECTIONS_UNAVAILABLE"],
    ["a changed file", csvFetch("id,full_name\n1,A\n"), "PROJECTIONS_FORMAT_CHANGED"],
  ])("answers %s with its own code and message", async (_, fetch, code) => {
    const { app } = buildAgentApp(standIn, { projections: { fetch } });
    const { isError, body } = await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE });
    expect(isError).toBe(true);
    expect(body.code).toBe(code);
    expect(body.message).toMatch(/Basketball Monster/);
  });

  it(`allows ${PROJECTION_CALLS_PER_MINUTE} projection calls a minute, then says when to retry`, async () => {
    const fetch = csvFetch();
    const { app, clock } = buildAgentApp(standIn, { projections: { fetch } });
    for (let call = 0; call < PROJECTION_CALLS_PER_MINUTE; call++) {
      expect((await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE })).isError).toBe(
        false
      );
    }
    const limited = await callTool(app, "get_projections", {
      leagueKey: AGENT_LEAGUE,
      view: "matchup",
    });
    expect(limited.body).toMatchObject({ code: "RATE_LIMITED", retryAfterSeconds: 60 });
    expect(fetch.mock.calls).toHaveLength(PROJECTION_CALLS_PER_MINUTE);

    clock.advance(60_000);
    expect((await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE })).isError).toBe(
      false
    );
  });

  it("logs one line per read with no link, key or rows", async () => {
    const lines: unknown[][] = [];
    const logger = { ...silentLogger, info: vi.fn((...line: unknown[]) => lines.push(line)) };
    logger.child = () => logger;
    const { app } = buildAgentApp(standIn, { logger, projections: { fetch: csvFetch() } });
    await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE });

    expect(lines.filter(([message]) => message === "basketball monster read")).toEqual([
      [
        "basketball monster read",
        { host: "basketballmonster.com", status: 200, bytes: CSV.length, rows: 13, durationMs: 0 },
      ],
    ]);
    const written = JSON.stringify(lines);
    expect(written).not.toContain("made-up-test-key");
    expect(written).not.toContain("exportcsv");
    expect(written).not.toContain("Schroder");
  });
});

describe("get_projection_history", () => {
  it("is listed only for the owner's agent", async () => {
    const owner = buildAgentApp(standIn, { projections: { fetch: csvFetch() } });
    expect(await toolNames(owner.app)).toContain("get_projection_history");
    const other = buildAgentApp(standIn, {
      projections: { fetch: csvFetch(), ownerUserId: "someone-else" },
    });
    expect(await toolNames(other.app)).not.toContain("get_projection_history");
  });

  it.each([
    [{}, "view"],
    [{ view: "changes", snapshot: "firstOfSlate" }, "view changes doesn't take snapshot"],
    [{ view: "changes", playerKeys: ["466.p.1105642"] }, "view changes doesn't take playerKeys"],
    [{ view: "accuracy", detail: "summary" }, "view accuracy doesn't take detail"],
  ])("refuses %o before any read", async (args, message) => {
    const { app, rpcCalls } = buildAgentApp(standIn, { projections: { fetch: csvFetch() } });
    const { isError, body } = await callTool(app, "get_projection_history", {
      leagueKey: AGENT_LEAGUE,
      ...args,
    });
    expect(isError).toBe(true);
    expect(JSON.stringify(body)).toContain(message);
    expect(rpcCalls).toEqual([]);
    expect(await standIn.requests()).toEqual([]);
  });

  it("reads the history with the agent's own token, never the file, and lists the gaps", async () => {
    const fetch = csvFetch();
    const { app, rpcCalls } = buildAgentApp(standIn, {
      projections: { fetch },
      historyRows: {
        read_projection_checks: [
          { checked_at: "2026-11-11T15:00:00+00:00", outcome: "unavailable", snapshot_id: null },
        ],
      },
    });
    const { isError, body } = await callTool(app, "get_projection_history", {
      leagueKey: AGENT_LEAGUE,
      view: "changes",
      from: "2026-11-11",
      to: "2026-11-11",
    });

    expect(isError).toBe(false);
    expect(fetch.mock.calls).toEqual([]);
    expect(rpcCalls.map((call) => call.name).sort()).toEqual([
      "read_projection_checks",
      "read_projection_snapshots",
    ]);
    expect(body).toMatchObject({
      source: "Yahoo Fantasy + Basketball Monster",
      days: [
        {
          date: "2026-11-11",
          checks: { total: 1, byOutcome: { unavailable: 1 } },
          updates: 0,
          gaps: [
            { kind: "missing", from: "2026-11-11 00:00", to: "2026-11-11 10:00", minutes: 600 },
            { kind: "failed", at: "2026-11-11 10:00", outcome: "unavailable" },
            { kind: "missing", from: "2026-11-11 10:00", to: "2026-11-11 15:00", minutes: 300 },
          ],
          changes: [],
        },
      ],
    });
  });
});
