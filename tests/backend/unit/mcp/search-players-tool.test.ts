import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { PlayerListResponse } from "../../../../shared/api/daily-stats";
import { lineOf, measured, missingLine } from "../../../../shared/domain";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import { searchPlayersTool } from "../../../../server/mcp/tools/search-players";
import { buildTeamTable } from "../../../support/builders";
import { noProjectionHistory } from "../../../support/context";

const LEAGUE = "466.l.1";
const NOW = Date.parse("2026-11-11T20:00:00.000Z");
type Listed = PlayerListResponse["players"][number];
type Json = Record<string, unknown>;

function listed(id: number, nbaTeam: string, ownership: Listed["ownership"]): Listed {
  return {
    player: {
      playerKey: `466.p.${id}`,
      name: `Player ${id}`,
      nbaTeam,
      positions: ["C"],
      injuryToday: null,
    },
    ownership,
    rostered: { week: 4, percent: id === 2 ? null : 40, change: 1 },
    rank: id,
  };
}

const PAGE = [
  listed(1, "BOS", { kind: "freeAgent" }),
  listed(2, "NYK", { kind: "waivers", clearsOn: "2026-11-13" }),
  listed(3, "BOS", { kind: "team", teamKey: `${LEAGUE}.t.4`, teamName: "Team 4" }),
];

/** BOS plays tonight and twice more this week; NYK plays only tomorrow. */
const SCHEDULE = {
  teams: [
    {
      nbaTeam: "BOS",
      games: ["2026-11-11", "2026-11-13", "2026-11-15"].map((date, index) => ({
        gameId: `b${index}`,
        date,
        opponent: "MIA",
        isHome: true,
        state: { kind: "scheduled", tipOff: `${date}T23:30:00.000Z` },
      })),
    },
    {
      nbaTeam: "NYK",
      games: [
        {
          gameId: "n1",
          date: "2026-11-12",
          opponent: "PHI",
          isHome: false,
          state: { kind: "scheduled", tipOff: "2026-11-12T23:30:00.000Z" },
        },
      ],
    },
  ],
};

function contextWith(weeks: { week: number; start: string; end: string }[]) {
  const clock = { now: () => NOW };
  const storage = { ownsLeague: async () => true } as unknown as ToolContext["storage"];
  const listPlayers = vi.fn(async (_key: string, query: { start: number }) => ({
    start: query.start,
    hasMore: false,
    players: query.start === 0 ? PAGE : [],
  }));
  const getPlayerStats = vi.fn(async (_key: string, period: string, keys: readonly string[]) => ({
    period,
    players: keys
      .filter((key) => key !== "466.p.3")
      .map((key) => ({
        playerKey: key,
        gamesPlayed: 2,
        line: lineOf({ "2": measured(61), "12": measured(key === "466.p.2" ? 40 : 20) }),
      })),
  }));
  /** Each player's log: two games played in the last 14 days, one sat out, one just before them and today's. */
  const getGameLogs = vi.fn(async (_key: string, keys: readonly string[]) => ({
    players: keys.map((playerKey) => ({
      playerKey,
      nbaTeam: "BOS",
      games: (
        [
          ["2026-10-27", 40, 30],
          ["2026-10-28", 30, 12],
          ["2026-11-05", 0, 0],
          ["2026-11-10", 34, 18],
          ["2026-11-11", 12, 4],
        ] as const
      ).map(([date, minutes, points]) => ({
        date,
        state: { kind: date === "2026-11-11" ? "live" : "final" },
        line:
          minutes === 0
            ? missingLine("didNotPlay")
            : lineOf({ "2": measured(minutes), "12": measured(points) }),
      })),
    })),
  }));
  const source = {
    getSchedule: async () => SCHEDULE,
    getGameLogs,
    getWeeks: async () => ({ weeks }),
    listPlayers,
    getPlayerStats,
  } as unknown as DailyStatsSource;
  const context: ToolContext = {
    storage,
    clock,
    leagues: {
      listLeagues: async () => [],
      getSeason: async () => buildTeamTable([]),
      getWeek: async () => buildTeamTable([{}]),
      getLeagueRules: async () => {
        throw new Error("search_players never reads league rules");
      },
    },
    dailyStats: () => ({ storage, clock, source }),
    today: () => "2026-11-11",
    projectionHistory: noProjectionHistory,
  };
  return { context, listPlayers, getPlayerStats, getGameLogs };
}

const WEEK = [{ week: 4, start: "2026-11-09", end: "2026-11-15" }];
const search = (args: Json) =>
  ({
    leagueKey: LEAGUE,
    status: "available",
    period: "season",
    rankPeriod: "season",
    sort: "rank",
    ...args,
  }) as never;

describe("search_players", () => {
  it("tells owners apart and sorts by a category, unknown averages last", async () => {
    const { context } = contextWith(WEEK);
    const body = (await searchPlayersTool.run(search({ sort: "12" }), context)) as {
      players: Json[];
      nextPage: unknown;
    };

    expect(body.players.map((player) => player.playerKey)).toEqual([
      "466.p.2",
      "466.p.1",
      "466.p.3",
    ]);
    expect(body.players.map((player) => player.owner)).toEqual([
      { kind: "waivers", clearsOn: "2026-11-13" },
      { kind: "freeAgent" },
      { kind: "team", teamKey: `${LEAGUE}.t.4`, teamName: "Team 4" },
    ]);
    expect(body.players[0]).toMatchObject({
      eligiblePositions: ["C"],
      rostered: { percent: null, underOnePercent: true },
      gamesPlayed: 2,
      minutesPerGame: { value: 30.5 },
      averages: { "12": { value: 20 } },
      schedule: { playsTonight: false, playsTomorrow: true, gamesLeftThisWeek: 1 },
    });
    expect(body.players[2]).toMatchObject({
      gamesPlayed: null,
      minutesPerGame: { value: null, reason: "unavailable" },
    });
    expect(body.nextPage).toBeNull();
    expect(body).toMatchObject({ periodDates: null });
  });

  it("keeps an NBA team's players with enough games left", async () => {
    const { context } = contextWith(WEEK);
    const body = (await searchPlayersTool.run(
      search({ nbaTeam: "BOS", minGamesLeft: 3, playsTonight: true }),
      context
    )) as { players: Json[] };
    expect(body.players.map((player) => player.playerKey)).toEqual(["466.p.1", "466.p.3"]);
  });

  it("reads no Yahoo page and says why when no NBA team can pass", async () => {
    const { context, listPlayers, getPlayerStats } = contextWith(WEEK);
    const body = (await searchPlayersTool.run(search({ minGamesLeft: 5 }), context)) as Json;
    expect(body).toMatchObject({
      players: [],
      nextPage: null,
      noneCanMatch: "No NBA team has 5 or more games left this scoring week",
    });
    expect(body).not.toHaveProperty("yahooPositions");
    expect(listPlayers).not.toHaveBeenCalled();
    expect(getPlayerStats).not.toHaveBeenCalled();
  });

  it.each([
    [{ nbaTeam: "NYK", playsTonight: true }, "NYK doesn't play tonight"],
    [
      { nbaTeam: "NYK", minGamesLeft: 2 },
      "NYK doesn't have 2 or more games left this scoring week",
    ],
    [
      { playsTonight: true, playsTomorrow: true, minGamesLeft: 1 },
      "No NBA team plays tonight and tomorrow with 1 or more game left this scoring week",
    ],
  ])("names the filters no NBA team fits: %o", async (args, reason) => {
    const { context } = contextWith(WEEK);
    const body = (await searchPlayersTool.run(search(args), context)) as Json;
    expect(body.noneCanMatch).toBe(reason);
  });

  it("says to search owned players when a name finds nobody, and only then", async () => {
    const { context, listPlayers } = contextWith(WEEK);
    const found = await searchPlayersTool.run(search({ search: "Player" }), context);
    expect(found).not.toHaveProperty("hint");

    listPlayers.mockImplementation(async (_key, { start }) => ({
      start,
      hasMore: false,
      players: [],
    }));
    const run = (args: Json) => searchPlayersTool.run(search(args), context);
    expect(await run({ search: "Booker" })).toMatchObject({
      players: [],
      hint: expect.stringContaining("status owned"),
    });
    expect(await run({ search: "Booker", status: "owned" })).not.toHaveProperty("hint");
    expect(await run({ position: "C" })).not.toHaveProperty("hint");
  });

  it("can't filter on the schedule outside a scoring week", async () => {
    const { context } = contextWith([]);
    await expect(
      searchPlayersTool.run(search({ playsTomorrow: true }), context)
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    const plain = (await searchPlayersTool.run(search({}), context)) as { players: Json[] };
    expect(plain.players[0]).toMatchObject({ schedule: null });
  });

  it("starts at the page it was given", async () => {
    const { context, listPlayers } = contextWith(WEEK);
    await searchPlayersTool.run(search({ page: "25:0" }), context);
    expect(listPlayers).toHaveBeenCalledWith(LEAGUE, expect.objectContaining({ start: 25 }));
  });

  it("orders the pool by Yahoo's season rank unless a recent rank period is asked for", async () => {
    const { context, listPlayers } = contextWith(WEEK);
    await searchPlayersTool.run(search({}), context);
    expect(listPlayers).toHaveBeenLastCalledWith(
      LEAGUE,
      expect.objectContaining({ sort: "actualRank", rankPeriod: "season" })
    );

    await searchPlayersTool.run(search({ rankPeriod: "last30", playsTonight: true }), context);
    expect(listPlayers).toHaveBeenLastCalledWith(
      LEAGUE,
      expect.objectContaining({ sort: "actualRank", rankPeriod: "last30" })
    );
  });

  it("offers no last14 rank period, which Yahoo has no ranking for", () => {
    const input = z.object(searchPlayersTool.input);
    const base = { leagueKey: LEAGUE };
    expect(input.safeParse({ ...base, rankPeriod: "last14" }).success).toBe(false);
    expect(input.parse(base).rankPeriod).toBe("season");
  });

  it("sums the last 14 days, ending yesterday, from the game log", async () => {
    const { context, getGameLogs, getPlayerStats } = contextWith(WEEK);
    const body = (await searchPlayersTool.run(search({ period: "last14" }), context)) as {
      period: string;
      periodDates: unknown;
      players: Json[];
    };

    expect(body.period).toBe("last14");
    expect(body.periodDates).toEqual({ from: "2026-10-28", to: "2026-11-10" });
    expect(body.players[0]).toMatchObject({
      gamesPlayed: 2,
      minutesPerGame: { value: 32 },
      averages: { "12": { value: 15 } },
    });
    expect(getGameLogs).toHaveBeenCalledWith(LEAGUE, ["466.p.1", "466.p.2", "466.p.3"]);
    expect(getPlayerStats).not.toHaveBeenCalled();
  });

  it("says did-not-play for minutes when no game in the period was played", async () => {
    const { context, getGameLogs } = contextWith(WEEK);
    getGameLogs.mockResolvedValueOnce({
      players: ["466.p.1", "466.p.2", "466.p.3"].map((playerKey) => ({
        playerKey,
        nbaTeam: "BOS",
        games: [],
      })),
    });
    const body = (await searchPlayersTool.run(search({ period: "last14" }), context)) as {
      players: Json[];
    };
    expect(body.players[0]).toMatchObject({
      gamesPlayed: 0,
      minutesPerGame: { value: null, reason: "did-not-play" },
    });
  });
});
