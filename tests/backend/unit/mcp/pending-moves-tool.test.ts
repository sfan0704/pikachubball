import { describe, expect, it, vi } from "vitest";
import type { LeagueRules, TradeReview } from "../../../../shared/domain";
import type {
  DailyStatsSource,
  PendingMoves,
  PendingTrade,
} from "../../../../server/fantasy/daily-stats-source";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import { getPendingMovesTool } from "../../../../server/mcp/tools/get-pending-moves";
import { noProjectionHistory } from "../../../support/context";

const LEAGUE = "466.l.1";
const T = (n: number) => `${LEAGUE}.t.${n}`;
const OWN = T(4);

type Json = Record<string, unknown>;

function trade(status: string, proposer: number, receiver: number): PendingTrade {
  return {
    transactionKey: `${LEAGUE}.pt.${proposer}${receiver}`,
    status,
    proposedAt: null,
    proposer: { teamKey: T(proposer), teamName: `Team ${proposer}` },
    receiver: { teamKey: T(receiver), teamName: `Team ${receiver}` },
    userCanRespond: null,
    note: null,
    players: [{ playerKey: "466.p.1", name: "A", from: T(proposer), to: T(receiver) }],
  };
}

/** A tool context whose user has team 4, over fixed pending moves and a trade review rule. */
function contextWith(pending: Omit<PendingMoves, "teamKey">, tradeReview: TradeReview) {
  const clock = { now: () => Date.parse("2026-01-15T20:00:00.000Z") };
  const storage = {
    ownsLeague: vi.fn(async (key: string) => key === LEAGUE),
  } as unknown as ToolContext["storage"];
  const getPendingMoves = vi.fn(async (_league: string, teamKey: string) => ({
    teamKey,
    ...pending,
  }));
  const source = { getPendingMoves } as unknown as DailyStatsSource;
  const context: ToolContext = {
    storage,
    clock,
    leagues: {
      listLeagues: async () => [
        { leagueKey: LEAGUE, teamKey: OWN, name: "L", season: 2025, status: "active" },
      ],
      getSeason: async () => {
        throw new Error("no season table in this test");
      },
      getWeek: async () => {
        throw new Error("no week tables in this test");
      },
      getLeagueRules: async () =>
        ({ tradeReview, fetchedAt: "2026-01-15T19:00:00.000Z" }) as unknown as LeagueRules,
    },
    dailyStats: () => ({ storage, clock, source }),
    today: () => "2026-01-15",
    projectionHistory: noProjectionHistory,
  };
  return { context, getPendingMoves };
}

const run = (context: ToolContext, leagueKey = LEAGUE) =>
  getPendingMovesTool.run({ leagueKey }, context) as Promise<Json>;

describe("get_pending_moves", () => {
  it("reads the user's own team, never a team the agent names", async () => {
    const { context, getPendingMoves } = contextWith(
      { waiverClaims: [], trades: [] },
      { by: "vote", days: 2 }
    );

    const body = await run(context);

    expect(getPendingMoves).toHaveBeenCalledExactlyOnceWith(LEAGUE, OWN);
    expect(body).toMatchObject({ leagueKey: LEAGUE, teamKey: OWN, waiverClaims: [], trades: [] });
    // The older of the two reads dates the answer.
    expect(body.fetchedAt).toBe("2026-01-15T19:00:00.000Z");
  });

  it("says an accepted trade waits on the commissioner, with the review's days", async () => {
    const { context } = contextWith(
      { waiverClaims: [], trades: [trade("accepted", 4, 7)] },
      { by: "commissioner", days: 1 }
    );

    const [out] = (await run(context)).trades as Json[];

    expect(out).toMatchObject({
      youProposed: true,
      otherTeam: { teamKey: T(7), teamName: "Team 7" },
      youGet: [],
      youGive: [{ playerKey: "466.p.1", name: "A" }],
      waitsOn: { value: "commissioner" },
      reviewDays: { value: 1 },
    });
  });

  it("doesn't guess who a trade waits on when Yahoo's status or the review is unknown", async () => {
    const { context } = contextWith(
      { waiverClaims: [], trades: [trade("accepted", 7, 4), trade("vetoed", 7, 4)] },
      { by: null, days: null }
    );

    const trades = (await run(context)).trades as Json[];

    expect(trades.map((out) => out.waitsOn)).toEqual([
      { value: null, reason: "unavailable" },
      { value: null, reason: "unavailable" },
    ]);
    expect(trades[0]).toMatchObject({ youProposed: false, reviewDays: { value: null } });
  });

  it("gives a claim's missing bid, priority and date as unavailable, never 0", async () => {
    const { context } = contextWith(
      {
        waiverClaims: [
          {
            transactionKey: `${LEAGUE}.w.c.4_1`,
            status: "pending",
            add: { playerKey: "466.p.1", name: "A" },
            drop: null,
            faabBid: null,
            priority: null,
            processesOn: null,
          },
        ],
        trades: [],
      },
      { by: "none", days: null }
    );

    const [claim] = (await run(context)).waiverClaims as Json[];

    expect(claim).toMatchObject({
      drop: null,
      faabBid: { value: null, reason: "unavailable" },
      priority: { value: null, reason: "unavailable" },
      processesOn: { value: null, reason: "unavailable" },
    });
  });

  it("refuses a league that isn't the user's without reading it", async () => {
    const { context, getPendingMoves } = contextWith(
      { waiverClaims: [], trades: [] },
      { by: "vote", days: 2 }
    );

    await expect(run(context, "466.l.2")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(getPendingMoves).not.toHaveBeenCalled();
  });
});
