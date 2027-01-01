import { describe, expect, it, vi } from "vitest";
import type { LeagueRules, TeamTable } from "../../../../shared/domain";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import type { DiscoveredLeague } from "../../../../server/fantasy/user-leagues";
import { getLeagueRulesTool } from "../../../../server/mcp/tools/get-league-rules";
import { getMatchupTool } from "../../../../server/mcp/tools/get-matchup";
import { getStandingsTool } from "../../../../server/mcp/tools/get-standings";
import { listLeaguesTool } from "../../../../server/mcp/tools/list-leagues";
import { buildLeagueSettings, buildTeamTable, withWeekGames } from "../../../support/builders";
import { noProjectionHistory } from "../../../support/context";

const LEAGUE = "466.l.1";
const T = (n: number) => `${LEAGUE}.t.${n}`;
const MINE: DiscoveredLeague = {
  leagueKey: LEAGUE,
  teamKey: T(1),
  name: "Test League",
  season: 2026,
  status: "active",
};

type Json = Record<string, unknown>;

/** A tool context over fixed tables: `season`, `current` and week numbers. */
function contextWith(options: {
  tables: Record<string, TeamTable>;
  leagues?: DiscoveredLeague[];
  source?: Partial<DailyStatsSource>;
  rules?: LeagueRules;
}): ToolContext {
  const clock = { now: () => Date.parse("2026-01-15T20:00:00.000Z") };
  const storage = {
    ownsLeague: vi.fn(async (key: string) => key !== "402.l.9"),
  } as unknown as ToolContext["storage"];
  const table = (scope: string) => {
    const found = options.tables[scope];
    if (!found) {
      throw new Error(`no ${scope} table in this test`);
    }
    return found;
  };
  return {
    storage,
    clock,
    leagues: {
      listLeagues: async () => options.leagues ?? [MINE],
      getSeason: async () => table("season"),
      getWeek: async (_key: string, week: number | "current") => table(String(week)),
      getLeagueRules: async () => {
        if (!options.rules) {
          throw new Error("no league rules in this test");
        }
        return options.rules;
      },
    },
    dailyStats: () => ({ storage, clock, source: (options.source ?? {}) as DailyStatsSource }),
    today: () => "2026-01-15",
    projectionHistory: noProjectionHistory,
  };
}

const ordinary = [{ pts: 100 }, { pts: 90 }, { pts: 80 }];

describe("list_leagues", () => {
  it("gives categories and team names only for leagues not finished, and leaves out unchecked ones", async () => {
    const finished = {
      ...MINE,
      leagueKey: "402.l.5",
      teamKey: "402.l.5.t.2",
      status: "finished",
    } as const;
    const unchecked = { ...MINE, leagueKey: "402.l.9", teamKey: "402.l.9.t.1" };
    const context = contextWith({
      tables: { season: buildTeamTable(ordinary, { scope: { kind: "season" } }) },
      leagues: [MINE, finished, unchecked],
    });
    const body = (await listLeaguesTool.run({}, context)) as { leagues: Json[] };

    expect(body.leagues).toHaveLength(2);
    expect(body.leagues[0]).toMatchObject({ teamName: "Team 1", categories: expect.any(Array) });
    expect(body.leagues[1]).toMatchObject({
      leagueKey: "402.l.5",
      teamName: null,
      categories: null,
    });
  });
});

describe("get_standings", () => {
  it("puts a team with no record last, with no place or luck, in a week", async () => {
    const week = withWeekGames(
      buildTeamTable(ordinary, {
        pairings: [{ teamKeys: [T(1), T(2)], winnerTeamKey: T(1), isTied: false }],
      })
    );
    const body = (await getStandingsTool.run(
      { leagueKey: LEAGUE, scope: 5 },
      contextWith({ tables: { "5": week } })
    )) as { teams: Json[]; scope: unknown };

    expect(body.scope).toEqual({ week: 5 });
    expect(body.teams.map((team) => team.teamKey)).toEqual([T(1), T(2), T(3)]);
    expect(body.teams[2]).toMatchObject({ place: null, record: null, luck: null });
    expect(body.teams[0]).toMatchObject({ isYours: true, place: 1 });
  });

  it("gives each team's manager name, null when Yahoo hides it", async () => {
    const week = withWeekGames(buildTeamTable(ordinary));
    const named = {
      ...week,
      teams: week.teams.map((team, index) => ({
        ...team,
        managerName: index === 0 ? "Howie" : null,
      })),
    };
    const body = (await getStandingsTool.run(
      { leagueKey: LEAGUE, scope: 5 },
      contextWith({ tables: { "5": named } })
    )) as { teams: Json[] };

    const byKey = new Map(body.teams.map((team) => [team.teamKey, team.managerName]));
    expect(byKey.get(T(1))).toBe("Howie");
    expect(byKey.get(T(2))).toBeNull();
  });

  it("marks a week a team sat out as skipped, without all-play for it", async () => {
    const week = withWeekGames(
      buildTeamTable(ordinary, { settings: buildLeagueSettings({ currentWeek: 8 }) }),
      [35, 35, 10]
    );
    const body = (await getStandingsTool.run(
      { leagueKey: LEAGUE, scope: 5 },
      contextWith({ tables: { "5": week } })
    )) as { teams: Json[] };
    const sat = body.teams.find((team) => team.teamKey === T(3));
    expect(sat).toMatchObject({ allPlay: null, skippedWeeks: [{ week: 5, played: 10 }] });
  });

  it("adds every week so far up for the season", async () => {
    const settings = buildLeagueSettings({ startWeek: 1, currentWeek: 2 });
    const season = buildTeamTable(ordinary, { scope: { kind: "season" }, settings });
    const records = [{ wins: 12, losses: 6, ties: 0 }, { wins: 9, losses: 9, ties: 0 }, null];
    const withRecords = {
      ...season,
      teams: season.teams.map((team, index) => ({ ...team, record: records[index] })),
    };
    const week = (n: number) =>
      withWeekGames(buildTeamTable(ordinary, { scope: { kind: "week", week: n }, settings }));
    const body = (await getStandingsTool.run(
      { leagueKey: LEAGUE, scope: "season" },
      contextWith({ tables: { season: withRecords, "1": week(1), current: week(2) } })
    )) as { teams: Json[]; weeksCounted: number };

    expect(body.weeksCounted).toBe(2);
    expect(body.teams[0]).toMatchObject({
      place: 1,
      allPlay: { record: { wins: expect.any(Number) }, place: 1 },
      luck: expect.any(Number),
    });
    expect(body.teams[2]).toMatchObject({ place: null, luck: null });
  });
});

describe("get_matchup", () => {
  const day = (teamKey: string) => ({ teamKey, date: "2026-01-15", players: [] });
  const source = {
    getTeamDay: async (_league: string, teamKey: string) => day(teamKey),
    getGameLogs: async () => ({ players: [] }),
  };

  it("has no opponent or score in a week the team has no pairing", async () => {
    const body = (await getMatchupTool.run(
      { leagueKey: LEAGUE, day: "today" },
      contextWith({ tables: { current: buildTeamTable(ordinary) }, source })
    )) as Json;

    expect(body).toMatchObject({ opponent: null, matchup: null, team: { games: null } });
    expect((body.players as { teams: unknown[] }).teams).toHaveLength(1);
  });

  it("is NOT_FOUND for a team key the week's table doesn't have", async () => {
    await expect(
      getMatchupTool.run(
        { leagueKey: LEAGUE, teamKey: T(9), day: "today" },
        contextWith({ tables: { current: buildTeamTable(ordinary) }, source })
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("is NOT_FOUND for the week when no scoring week holds today", async () => {
    const weeks = {
      getWeeks: async () => ({ weeks: [{ week: 1, start: "2025-10-20", end: "2025-10-26" }] }),
    };
    await expect(
      getMatchupTool.run(
        { leagueKey: LEAGUE, day: "week" },
        contextWith({ tables: { current: buildTeamTable(ordinary) }, source: weeks })
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("get_league_rules", () => {
  const rules: LeagueRules = {
    leagueKey: LEAGUE,
    categories: buildLeagueSettings().categories,
    rosterSlots: [
      { position: "G", count: 1, kind: "starting", fits: ["PG", "SG"] },
      { position: "X", count: 1, kind: null, fits: null },
    ],
    seasonAddLimit: { kind: "unlimited" },
    weeklyAddLimit: { kind: "limited", cap: 4 },
    waivers: { type: "R", days: 2, usesFaab: false },
    tradeDeadline: null,
    addsCountSameDay: true,
    tradeReview: { by: "vote", days: 2 },
    playoffStartWeek: 19,
    playoffTeams: 6,
    draftType: "snake",
    teams: [
      {
        teamKey: T(1),
        teamName: "Team 1",
        addsThisWeek: { week: 3, used: 5 },
        addsThisSeason: 12,
        tradesThisSeason: null,
        waiverPriority: 2,
        faabLeft: null,
      },
    ],
    fetchedAt: "2026-01-15T19:00:00.000Z",
  };

  it("gives each cap's use and what is left, and says why a setting is missing", async () => {
    const body = (await getLeagueRulesTool.run(
      { leagueKey: LEAGUE },
      contextWith({ tables: {}, rules })
    )) as Json;

    expect(body).toMatchObject({
      fetchedAt: "2026-01-15T19:00:00.000Z",
      addCaps: { season: { value: null, reason: "unlimited" }, weekly: { value: 4 } },
      tradeDeadline: { value: null, reason: "unavailable" },
      draftType: { value: "snake" },
    });
    expect(body.rosterSlots).toEqual([
      { position: "G", count: 1, kind: "starting", fits: ["PG", "SG"] },
      { position: "X", count: 1, kind: null, fits: null, reason: "unavailable" },
    ]);
    expect((body.teams as Json[])[0]).toEqual({
      teamKey: T(1),
      teamName: "Team 1",
      addsThisWeek: { value: { week: 3, used: 5, cap: 4, left: 0 } },
      addsThisSeason: { value: { used: 12, cap: null, left: null } },
      tradesThisSeason: { value: null, reason: "unavailable" },
      waiverPriority: { value: 2 },
      faabLeft: { value: null, reason: "unavailable" },
    });
  });

  it("says a cap it couldn't read is unavailable, not unlimited", async () => {
    const unread: LeagueRules = {
      ...rules,
      weeklyAddLimit: { kind: "unreadable", reason: "missing" },
    };
    const body = await getLeagueRulesTool.run(
      { leagueKey: LEAGUE },
      contextWith({ tables: {}, rules: unread })
    );
    expect(body).toMatchObject({
      addCaps: { weekly: { value: null, reason: "unavailable" } },
    });
  });

  it("checks the league before reading anything", async () => {
    await expect(
      getLeagueRulesTool.run({ leagueKey: "402.l.9" }, contextWith({ tables: {}, rules }))
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
