import { describe, expect, it, vi } from "vitest";
import type { PlayerListResponse } from "../../../../shared/api/daily-stats";
import { lineOf, measured } from "../../../../shared/domain";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import { searchPlayersTool } from "../../../../server/mcp/tools/search-players";
import { buildTeamTable } from "../../../support/builders";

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
        line: lineOf({ "12": measured(key === "466.p.2" ? 40 : 20) }),
      })),
  }));
  const source = {
    getSchedule: async () => SCHEDULE,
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
  };
  return { context, listPlayers, getPlayerStats };
}

const WEEK = [{ week: 4, start: "2026-11-09", end: "2026-11-15" }];
const search = (args: Json) =>
  ({ leagueKey: LEAGUE, status: "available", period: "season", sort: "rank", ...args }) as never;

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
      rostered: { percent: null, underOnePercent: true },
      averages: { "12": { value: 20 } },
      schedule: { playsTonight: false, playsTomorrow: true, gamesLeftThisWeek: 1 },
    });
    expect(body.players[2]).toMatchObject({ gamesPlayed: null });
    expect(body.nextPage).toBeNull();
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
});
