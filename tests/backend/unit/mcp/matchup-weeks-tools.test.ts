import { describe, expect, it, vi } from "vitest";
import type { MatchupPairing, TeamTable } from "../../../../shared/domain";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import { getMatchupTool } from "../../../../server/mcp/tools/get-matchup";
import { getScheduleTool } from "../../../../server/mcp/tools/get-schedule";
import { buildLeagueSettings, buildTeamTable, withWeekGames } from "../../../support/builders";
import { noProjectionHistory } from "../../../support/context";

const LEAGUE = "466.l.1";
const T = (n: number) => `${LEAGUE}.t.${n}`;
type Json = Record<string, unknown>;

const settings = buildLeagueSettings({ startWeek: 1, endWeek: 4, currentWeek: 2 });
const pairing = (a: number, b: number, winner: number | null = null): MatchupPairing => ({
  teamKeys: [T(a), T(b)],
  winnerTeamKey: winner === null ? null : T(winner),
  isTied: false,
});

/** Week 1 finished (team 1 beat team 2), week 2 in progress, week 3 to come, week 4 not set. */
const WEEKS: Record<string, TeamTable> = {
  "1": withWeekGames(
    buildTeamTable([{ pts: 500 }, { pts: 400 }], {
      scope: { kind: "week", week: 1 },
      settings,
      pairings: [pairing(1, 2, 1)],
    })
  ),
  current: withWeekGames(
    buildTeamTable([{ pts: 100 }, { pts: 150 }], {
      scope: { kind: "week", week: 2 },
      settings,
      pairings: [pairing(1, 2)],
    })
  ),
  "3": buildTeamTable([{ pts: null }, { pts: null }], {
    scope: { kind: "week", week: 3 },
    settings,
    pairings: [pairing(1, 2)],
  }),
  "4": { ...buildTeamTable([], { scope: { kind: "week", week: 4 }, settings }), teams: [] },
};

/** A tool context over the weeks above; `asked` records each week table read from Yahoo. */
function contextOver(tables: Record<string, TeamTable> = WEEKS) {
  const asked: string[] = [];
  const clock = { now: () => Date.parse("2026-01-15T20:00:00.000Z") };
  const storage = {
    ownsLeague: vi.fn(async () => true),
  } as unknown as ToolContext["storage"];
  const source = {
    getWeeks: async () => ({
      weeks: [1, 2, 3, 4].map((week) => ({
        week,
        start: `2026-01-0${week}`,
        end: `2026-01-1${week}`,
      })),
    }),
    getTeamDay: async (_league: string, teamKey: string) => ({
      teamKey,
      date: "2026-01-15",
      players: [],
    }),
    getGameLogs: async () => ({ players: [] }),
  } as unknown as DailyStatsSource;
  const context: ToolContext = {
    storage,
    clock,
    leagues: {
      listLeagues: async () => [
        { leagueKey: LEAGUE, teamKey: T(1), name: "Test", season: 2026, status: "active" },
      ],
      getSeason: async () => {
        throw new Error("no season table in this test");
      },
      getWeek: async (_key: string, week: number | "current") => {
        asked.push(String(week));
        const table = tables[String(week)];
        if (!table) {
          throw new Error(`no week ${week} in this test`);
        }
        return table;
      },
      getLeagueRules: async () => {
        throw new Error("no league rules in this test");
      },
    },
    dailyStats: () => ({ storage, clock, source }),
    today: () => "2026-01-15",
    projectionHistory: noProjectionHistory,
  };
  return { context, asked };
}

describe("get_matchup with a week", () => {
  it("gives a finished week's totals, who won each category, the score and Yahoo's result", async () => {
    const { context } = contextOver();
    const body = (await getMatchupTool.run(
      { leagueKey: LEAGUE, week: 1, day: "today" },
      context
    )) as Json;

    expect(body).toMatchObject({ week: 1, status: "finished", day: null, players: null });
    expect(body.team).toMatchObject({ teamKey: T(1), weekTotals: { "12": { value: 500 } } });
    expect(body.opponent).toMatchObject({ teamKey: T(2), weekTotals: { "12": { value: 400 } } });
    expect(body.matchup).toMatchObject({
      result: "win",
      byCategory: { "12": { leader: "mine", mine: { value: 500 }, theirs: { value: 400 } } },
    });
  });

  it("gives the other team's side when asked for it", async () => {
    const { context } = contextOver();
    const body = (await getMatchupTool.run(
      { leagueKey: LEAGUE, teamKey: T(2), week: 1, day: "today" },
      context
    )) as Json;
    expect(body.matchup).toMatchObject({ result: "loss" });
  });

  it("gives a future week's opponent with no result yet", async () => {
    const { context } = contextOver();
    const body = (await getMatchupTool.run(
      { leagueKey: LEAGUE, week: 3, day: "today" },
      context
    )) as Json;

    expect(body).toMatchObject({ status: "not-started", opponent: { teamKey: T(2) } });
    expect(body.matchup).toMatchObject({ result: null, score: { complete: false } });
  });

  it("names the team but has no opponent in a week Yahoo hasn't paired yet", async () => {
    const { context } = contextOver();
    const body = (await getMatchupTool.run(
      { leagueKey: LEAGUE, week: 4, day: "today" },
      context
    )) as Json;

    expect(body).toMatchObject({
      team: { teamKey: T(1), teamName: "Team 1", games: null },
      opponent: null,
      matchup: null,
    });
  });

  it("reads this week once and gives its players when the week asked is this week", async () => {
    const { context, asked } = contextOver();
    const body = (await getMatchupTool.run(
      { leagueKey: LEAGUE, week: 2, day: "today" },
      context
    )) as Json;

    expect(asked).toEqual(["current"]);
    expect(body).toMatchObject({ week: 2, status: "in-progress", day: "today" });
    expect((body.players as { teams: unknown[] }).teams).toHaveLength(2);
  });

  it("refuses a week outside the season without asking Yahoo for it", async () => {
    const { context, asked } = contextOver();
    await expect(
      getMatchupTool.run({ leagueKey: LEAGUE, week: 9, day: "today" }, context)
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringContaining("1 to 4"),
    });
    expect(asked).toEqual(["current"]);
  });

  it("is NOT_FOUND for a team in neither week", async () => {
    const { context } = contextOver();
    await expect(
      getMatchupTool.run({ leagueKey: LEAGUE, teamKey: T(9), week: 4, day: "today" }, context)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("get_schedule", () => {
  it("gives every week's dates, status and opponent, with score and result once played", async () => {
    const { context, asked } = contextOver();
    const body = (await getScheduleTool.run({ leagueKey: LEAGUE }, context)) as {
      team: Json;
      currentWeek: number;
      weeks: Json[];
    };

    expect(asked.sort()).toEqual(["1", "3", "4", "current"]);
    expect(body.team).toEqual({ teamKey: T(1), teamName: "Team 1" });
    expect(body.currentWeek).toBe(2);
    expect(body.weeks.map((week) => [week.week, week.status, week.result])).toEqual([
      [1, "finished", "win"],
      [2, "in-progress", null],
      [3, "not-started", null],
      [4, "not-started", null],
    ]);
    expect(body.weeks[0]).toMatchObject({
      start: "2026-01-01",
      end: "2026-01-11",
      opponent: { teamKey: T(2), teamName: "Team 2" },
      score: { wins: expect.any(Number), complete: true },
    });
    expect(body.weeks[2]).toMatchObject({ opponent: { teamKey: T(2) }, score: null });
    expect(body.weeks[3]).toMatchObject({ opponent: null, score: null });
  });

  it("gives another team's schedule from its side", async () => {
    const { context } = contextOver();
    const body = (await getScheduleTool.run({ leagueKey: LEAGUE, teamKey: T(2) }, context)) as {
      weeks: Json[];
    };
    expect(body.weeks[0]).toMatchObject({ result: "loss", opponent: { teamKey: T(1) } });
  });

  it("has no dates for a week Yahoo's game weeks leave out", async () => {
    const { context } = contextOver({
      ...WEEKS,
      current: { ...WEEKS.current, settings: { ...settings, endWeek: 5 } },
      "5": { ...WEEKS["4"], scope: { kind: "week", week: 5 } },
    });
    const body = (await getScheduleTool.run({ leagueKey: LEAGUE }, context)) as { weeks: Json[] };
    expect(body.weeks[4]).toMatchObject({ week: 5, start: null, end: null });
  });

  it("is NOT_FOUND for a team no week has", async () => {
    const { context } = contextOver();
    await expect(
      getScheduleTool.run({ leagueKey: LEAGUE, teamKey: T(9) }, context)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
