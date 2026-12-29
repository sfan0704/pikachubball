import { describe, expect, it } from "vitest";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import { getNbaScheduleTool } from "../../../../server/mcp/tools/get-nba-schedule";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import { noProjectionHistory } from "../../../support/context";

const tipOff = "2026-11-12T00:30:00.000Z";

/** A league schedule where both sides of one live game and one side of a final are listed. */
const schedule = {
  teams: [
    {
      nbaTeam: "BOS",
      games: [
        {
          gameId: "g1",
          date: "2026-11-11",
          opponent: "NYK",
          isHome: true,
          state: {
            kind: "live",
            tipOff,
            progress: { kind: "clock", period: 2, clock: "3:10", ownScore: 50, opponentScore: 44 },
          },
        },
      ],
    },
    {
      nbaTeam: "NYK",
      games: [
        {
          gameId: "g1",
          date: "2026-11-11",
          opponent: "BOS",
          isHome: false,
          state: {
            kind: "live",
            tipOff,
            progress: { kind: "clock", period: 2, clock: "3:10", ownScore: 44, opponentScore: 50 },
          },
        },
        {
          gameId: "g0",
          date: "2026-11-10",
          opponent: "MIA",
          isHome: false,
          state: { kind: "final", tipOff, result: "W", ownScore: 120, opponentScore: 99 },
        },
        {
          gameId: "g2",
          date: "2026-11-12",
          opponent: "PHI",
          isHome: true,
          state: { kind: "live", tipOff, progress: { kind: "text", text: "Delayed" } },
        },
      ],
    },
  ],
} as const;

function context(): ToolContext {
  const now = Date.parse("2026-11-11T20:00:00.000Z");
  const clock = { now: () => now };
  const storage = { ownsLeague: async () => true } as unknown as ToolContext["storage"];
  const source = { getSchedule: async () => schedule } as unknown as DailyStatsSource;
  return {
    storage,
    clock,
    leagues: {} as ToolContext["leagues"],
    dailyStats: () => ({ storage, clock, source }),
    today: () => "2026-11-11",
    projectionHistory: noProjectionHistory,
  };
}

describe("get_nba_schedule", () => {
  it("tells each game once, with home and away scores whichever side listed it", async () => {
    const body = (await getNbaScheduleTool.run(
      { leagueKey: "466.l.1", from: "2026-11-10", to: "2026-11-12" },
      context()
    )) as { dates: { date: string; games: Record<string, unknown>[] }[]; gamesByTeam: unknown };

    expect(body.dates).toEqual([
      {
        date: "2026-11-10",
        games: [
          {
            gameId: "g0",
            date: "2026-11-10",
            home: "MIA",
            away: "NYK",
            state: "final",
            tipOff,
            homeScore: 99,
            awayScore: 120,
          },
        ],
      },
      {
        date: "2026-11-11",
        games: [
          {
            gameId: "g1",
            date: "2026-11-11",
            home: "BOS",
            away: "NYK",
            state: "live",
            tipOff,
            period: 2,
            clock: "3:10",
            homeScore: 50,
            awayScore: 44,
          },
        ],
      },
      {
        date: "2026-11-12",
        games: [
          {
            gameId: "g2",
            date: "2026-11-12",
            home: "NYK",
            away: "PHI",
            state: "live",
            tipOff,
            progress: "Delayed",
          },
        ],
      },
    ]);
    expect(body.gamesByTeam).toEqual({ BOS: 1, NYK: 3 });
  });
});
