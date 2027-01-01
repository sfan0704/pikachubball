import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { actionsReportSchema, playersReportSchema } from "../../../shared/api/daily-report";
import type { UserLeague } from "../../../shared/api/leagues";
import { FixtureDailyStatsSource } from "../../../server/fantasy/fixture/fixture-daily-stats-source";
import type { FantasyDataSource } from "../../../server/fantasy/fantasy-data-source";
import { createApp } from "../../../server/http/app";
import { createAppErrorHandler } from "../../../server/http/composition-root";
import type { OwnerScopedStorage } from "../../../server/storage/yahoo-token-storage";
import {
  AGENT_LEAGUE as LEAGUE,
  AGENT_TEAM as TEAM,
  AGENT_TEST_TIME,
  buildAgentApp,
  callTool,
  startStandIn,
  type StandIn,
} from "../../support/agent-tools";
import { buildLeagueSettings, buildTeamTable } from "../../support/builders";
import { fixedClock } from "../../support/clock";
import {
  buildTestDependencies,
  openedRequest,
  signedInSupabaseClient,
} from "../../support/dependencies";

const pathOf = (section: string, punts?: string, team = TEAM) =>
  `/api/leagues/${LEAGUE}/teams/${team}/report/${section}${punts ? `?punts=${punts}` : ""}`;

/** The app over the fixture source, for a league in `status` at `now`. */
function buildFixtureApp({
  status = "active",
  now = AGENT_TEST_TIME,
  member = true,
}: { status?: UserLeague["status"]; now?: string; member?: boolean } = {}) {
  const clock = fixedClock(now);
  const table = buildTeamTable([{}, {}], {
    settings: buildLeagueSettings({ leagueKey: LEAGUE, currentWeek: 5 }),
  });
  const leagues = {
    listLeagues: async () => [
      { leagueKey: LEAGUE, teamKey: TEAM, name: "Test", season: 2026, status },
    ],
    getWeek: async () => table,
    getSeason: async () => table,
  } as unknown as FantasyDataSource;
  const storage = {
    openRequest: openedRequest,
    ownsLeague: vi.fn().mockResolvedValue(member),
  } as unknown as OwnerScopedStorage;
  const dependencies = buildTestDependencies({
    clock,
    createSupabaseClient: () => signedInSupabaseClient,
    createOwnerStorage: () => storage,
    createFantasyDataSource: () => leagues,
    createDailyStatsSource: () => new FixtureDailyStatsSource(clock),
  });
  const app = createApp(dependencies);
  app.use(createAppErrorHandler(dependencies));
  return app;
}

describe("the report endpoint and get_daily_report on the same recorded data", () => {
  let standIn: StandIn;
  beforeAll(async () => {
    standIn = await startStandIn();
  });
  afterAll(() => new Promise<void>((resolve) => standIn.server.close(() => resolve())));
  beforeEach(() => standIn.scenario("ok"));

  it.each([
    ["my_players", playersReportSchema],
    ["opponent_players", playersReportSchema],
    ["actions", actionsReportSchema],
  ] as const)("give the same %s: every number, rank and finding", async (section, schema) => {
    const { app } = buildAgentApp(standIn);
    const tool = await callTool(app, "get_daily_report", {
      leagueKey: LEAGUE,
      section,
      punts: ["FG%", "TO"],
    });
    const response = await request(app).get(pathOf(section, "5,19"));

    expect(response.status).toBe(200);
    expect(schema.parse(response.body)).toEqual(response.body);
    const { yesterday, categories, fetchedAt, ...shown } = response.body;
    expect(shown.status).toBe("ready");
    // The tool says more, and never anything different; only the screen's comparisons are its own.
    const { outlook: _outlook, players, ...same } = shown;
    const shared = (players as { night: unknown }[] | undefined)?.map(
      ({ night: _night, ...player }) => player
    );
    expect(tool.body).toMatchObject(shared === undefined ? same : { ...same, players: shared });
    expect(yesterday).toMatch(/^(reported|no-games|not-finished)$/);
    expect(fetchedAt).toBe(tool.body.fetchedAt);
    expect(categories).toHaveLength((tool.body.categories as unknown[]).length);
  });

  it("give the same rankings where there are players to rank", async () => {
    const { app } = buildAgentApp(standIn, { fixtureDailyStats: true });
    const ranked = async (punts?: string) => {
      const { body } = await request(app).get(pathOf("actions", punts));
      const report = actionsReportSchema.parse(body);
      if (report.status !== "ready") {
        throw new Error("the fixture league has a report");
      }
      return report;
    };
    const tool = await callTool(app, "get_daily_report", {
      leagueKey: LEAGUE,
      section: "actions",
      punts: ["FG%", "TO"],
    });

    const punting = await ranked("5,19");
    // A starter's line can't be read here, so neither has an order for the week, and both say why.
    expect(punting.availableThisWeek.order).toEqual({ kind: "none", reason: "no-forecast" });
    expect(punting.availableThisSeason.players.length).toBeGreaterThan(10);
    const { availableThisWeek, availableThisSeason } = punting;
    expect(tool.body).toMatchObject({ availableThisWeek, availableThisSeason });

    const everything = await ranked();
    expect(everything.availableThisSeason).not.toEqual(availableThisSeason);
    // A category the league doesn't have may still be among the saved punts: it changes nothing.
    expect(await ranked("999")).toEqual(everything);
  });

  it("answers for the team in the URL, not only the user's own", async () => {
    const { app } = buildAgentApp(standIn);
    const other = await request(app).get(pathOf("my_players", undefined, `${LEAGUE}.t.3`));
    expect(other.body.team.teamKey).toBe(`${LEAGUE}.t.3`);
  });

  it("says Yahoo is unavailable as every other endpoint does", async () => {
    await standIn.scenario("unavailable");
    const { app } = buildAgentApp(standIn);
    const response = await request(app).get(pathOf("my_players"));
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.body).toHaveProperty("requestId");
  });
});

describe("the report endpoint", () => {
  it("refuses a league the user doesn't have", async () => {
    const response = await request(buildFixtureApp({ member: false })).get(pathOf("my_players"));
    expect([response.status, response.body.code]).toEqual([403, "FORBIDDEN"]);
  });

  it.each([
    pathOf("rotations"),
    pathOf("everything"),
    pathOf("actions", "TO"),
    pathOf("actions", "5,,19"),
    `/api/leagues/466.l.200000/teams/${TEAM}/report/actions`,
  ])("rejects %s", async (path) => {
    const response = await request(buildFixtureApp()).get(path);
    expect([response.status, response.body.code]).toEqual([400, "VALIDATION_ERROR"]);
  });

  it.each([
    ["preseason", AGENT_TEST_TIME, "season-not-started"],
    ["finished", AGENT_TEST_TIME, "season-finished"],
  ] as const)("says why there is no report in a league that is %s", async (status, now, answer) => {
    const app = buildFixtureApp({ status, now });
    for (const section of ["my_players", "actions"]) {
      const { body } = await request(app).get(pathOf(section));
      expect(body).toEqual({ status: answer, fetchedAt: AGENT_TEST_TIME });
    }
  });
});
