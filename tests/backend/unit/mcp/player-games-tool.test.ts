import { describe, expect, it, vi } from "vitest";
import { lineOf, measured, missing, missingLine } from "../../../../shared/domain";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import { getPlayerGamesTool } from "../../../../server/mcp/tools/get-player-games";
import { buildTeamTable } from "../../../support/builders";
import { noProjectionHistory } from "../../../support/context";

const LEAGUE = "466.l.1";
type Json = Record<string, unknown>;

const final = (date: string) => ({
  kind: "final",
  tipOff: `${date}T23:30:00.000Z`,
  result: "W",
  ownScore: 110,
  opponentScore: 100,
});

/** Yahoo lists the newest game first, and games still to come too. */
const GAMES = [
  {
    gameId: "g4",
    date: "2026-11-12",
    opponent: "MIA",
    isHome: true,
    state: { kind: "scheduled", tipOff: "2026-11-12T23:30:00.000Z" },
    minutes: missing("notYetPlayed"),
    line: missingLine("notYetPlayed"),
  },
  {
    gameId: "g3",
    date: "2026-11-10",
    opponent: "NYK",
    isHome: false,
    state: final("2026-11-10"),
    minutes: missing("didNotPlay"),
    line: missingLine("didNotPlay"),
  },
  {
    gameId: "g2",
    date: "2026-11-08",
    opponent: "PHI",
    isHome: true,
    state: final("2026-11-08"),
    minutes: missing("unavailable"),
    line: lineOf({}),
  },
  {
    gameId: "g1",
    date: "2026-11-06",
    opponent: "TOR",
    isHome: true,
    state: final("2026-11-06"),
    minutes: measured(31.5),
    line: lineOf({ "12": measured(22) }),
  },
];

function contextWithLogs() {
  const clock = { now: () => Date.parse("2026-11-11T20:00:00.000Z") };
  const storage = { ownsLeague: async () => true } as unknown as ToolContext["storage"];
  const getGameLogs = vi.fn(async (_key: string, keys: readonly string[]) => ({
    players: keys.map((playerKey) => ({ playerKey, nbaTeam: "BOS", games: GAMES })),
  }));
  const getPlayerNames = vi.fn(async (_key: string, keys: readonly string[]) => ({
    players: keys.map((playerKey) => ({ playerKey, name: `Name of ${playerKey}` })),
  }));
  const source = { getGameLogs, getPlayerNames } as unknown as DailyStatsSource;
  const context: ToolContext = {
    storage,
    clock,
    leagues: {
      listLeagues: async () => [],
      getSeason: async () => buildTeamTable([]),
      getWeek: async () => buildTeamTable([{}]),
      getLeagueRules: async () => {
        throw new Error("get_player_games never reads league rules");
      },
    },
    dailyStats: () => ({ storage, clock, source }),
    today: () => "2026-11-11",
    projectionHistory: noProjectionHistory,
  };
  return { context, getGameLogs };
}

describe("get_player_games", () => {
  it("gives finished games oldest first, with why minutes are missing", async () => {
    const { context, getGameLogs } = contextWithLogs();
    const body = (await getPlayerGamesTool.run(
      { leagueKey: LEAGUE, playerKeys: ["466.p.7"] } as never,
      context
    )) as { players: { playerKey: string; games: Json[] }[] };

    expect(getGameLogs).toHaveBeenCalledWith(LEAGUE, ["466.p.7"]);
    const [player] = body.players;
    expect(player).toMatchObject({ playerKey: "466.p.7", name: "Name of 466.p.7" });
    expect(player.games.map((game) => game.date)).toEqual([
      "2026-11-06",
      "2026-11-08",
      "2026-11-10",
    ]);
    expect(player.games.map((game) => game.minutes)).toEqual([
      { value: 31.5 },
      { value: null, reason: "unavailable" },
      { value: null, reason: "did-not-play" },
    ]);
    expect(player.games[0]).toMatchObject({
      opponent: "TOR",
      home: true,
      state: "final",
      result: "W",
      score: "110-100",
    });
  });

  it("keeps only games on or after from", async () => {
    const { context } = contextWithLogs();
    const body = (await getPlayerGamesTool.run(
      { leagueKey: LEAGUE, playerKeys: ["466.p.7", "466.p.8"], from: "2026-11-08" } as never,
      context
    )) as { players: { name: string; games: Json[] }[] };

    expect(body.players.map((player) => player.name)).toEqual([
      "Name of 466.p.7",
      "Name of 466.p.8",
    ]);
    expect(body.players[1].games.map((game) => game.date)).toEqual(["2026-11-08", "2026-11-10"]);
  });
});
