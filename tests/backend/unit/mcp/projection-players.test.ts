import { describe, expect, it } from "vitest";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import { listedPlayersToday } from "../../../../server/mcp/tools/projection-players";

const GAME = {
  gameId: "g1",
  date: "2026-11-11",
  opponent: "BOS",
  isHome: true,
  state: { kind: "scheduled", tipOff: "2026-11-12T00:00:00.000Z" },
  minutes: null,
  line: { stats: {}, otherwise: "notYetPlayed" },
};

function access() {
  const source = {
    getPlayerNames: async () => ({
      players: [
        { playerKey: "466.p.1", name: "Plays Today" },
        { playerKey: "466.p.2", name: "Rests Today" },
        { playerKey: "466.p.3", name: "No Log" },
      ],
    }),
    getGameLogs: async () => ({
      players: [
        { playerKey: "466.p.1", nbaTeam: "CHA", games: [GAME] },
        { playerKey: "466.p.2", nbaTeam: "DEN", games: [{ ...GAME, date: "2026-11-10" }] },
      ],
    }),
  } as unknown as DailyStatsSource;
  return {
    storage: { ownsLeague: async () => true },
    source,
    clock: { now: () => Date.parse("2026-11-11T20:00:00Z") },
  };
}

describe("listedPlayersToday", () => {
  it("gives each listed player's team and today's game, null when they have none", async () => {
    const today = await listedPlayersToday(
      access(),
      "466.l.100000",
      ["466.p.1", "466.p.2", "466.p.3", "466.p.1"],
      "2026-11-11"
    );
    expect(today.players).toEqual([
      { playerKey: "466.p.1", name: "Plays Today", nbaTeam: "CHA" },
      { playerKey: "466.p.2", name: "Rests Today", nbaTeam: "DEN" },
      { playerKey: "466.p.3", name: "No Log", nbaTeam: "" },
    ]);
    expect(today.games.get("466.p.1")).toMatchObject({ opponent: "BOS" });
    expect(today.games.get("466.p.2")).toBeNull();
    expect(today.games.has("466.p.3")).toBe(false);
  });
});
