import { describe, expect, it, vi } from "vitest";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import type { DailyStatsSource, Draft } from "../../../../server/fantasy/daily-stats-source";
import { getDraftResultsTool } from "../../../../server/mcp/tools/get-draft-results";
import { buildTeamTable } from "../../../support/builders";
import { noProjectionHistory } from "../../../support/context";

const LEAGUE = "466.l.1";
const T = (n: number) => `${LEAGUE}.t.${n}`;
const P = (n: number) => `466.p.${n}`;

type Json = Record<string, unknown>;

/** A tool context over a fixed draft and a three-team season table. */
function contextWith(draft: Draft) {
  const clock = { now: () => Date.parse("2026-01-15T20:00:00.000Z") };
  const storage = {
    ownsLeague: vi.fn(async (key: string) => key === LEAGUE),
  } as unknown as ToolContext["storage"];
  const getSeason = vi.fn(async () => buildTeamTable([{ pts: 1 }, { pts: 2 }, { pts: 3 }]));
  const getPlayerNames = vi.fn(async (_league: string, keys: readonly string[]) => ({
    players: keys.map((playerKey) => ({ playerKey, name: `Name ${playerKey}` })),
  }));
  const source = { getDraft: async () => draft, getPlayerNames } as unknown as DailyStatsSource;
  const context: ToolContext = {
    storage,
    clock,
    leagues: {
      listLeagues: async () => [],
      getSeason,
      getWeek: async () => {
        throw new Error("no week tables in this test");
      },
      getLeagueRules: async () => {
        throw new Error("no league rules in this test");
      },
    },
    dailyStats: () => ({ storage, clock, source }),
    today: () => "2026-01-15",
    projectionHistory: noProjectionHistory,
  };
  return { context, getSeason, getPlayerNames };
}

const run = (context: ToolContext, leagueKey = LEAGUE) =>
  getDraftResultsTool.run({ leagueKey }, context) as Promise<Json>;

describe("get_draft_results", () => {
  it("gives every auction pick with its team, player and price", async () => {
    const { context, getPlayerNames } = contextWith({
      isAuction: true,
      picks: [
        { pick: 1, round: 1, teamKey: T(2), playerKey: P(10), cost: 45 },
        { pick: 2, round: 1, teamKey: T(9), playerKey: P(11), cost: 0 },
      ],
    });

    const body = await run(context);

    expect(body).toMatchObject({
      source: "Yahoo Fantasy",
      leagueKey: LEAGUE,
      status: "drafted",
      isAuction: true,
    });
    expect(body.picks).toEqual([
      {
        pick: 1,
        teamKey: T(2),
        teamName: "Team 2",
        playerKey: P(10),
        playerName: `Name ${P(10)}`,
        price: 45,
      },
      // A team the standings don't list keeps its key, with no name made up.
      {
        pick: 2,
        teamKey: T(9),
        teamName: null,
        playerKey: P(11),
        playerName: `Name ${P(11)}`,
        price: 0,
      },
    ]);
    expect(getPlayerNames).toHaveBeenCalledOnce();
  });

  it("gives a snake draft's picks with null prices", async () => {
    const { context } = contextWith({
      isAuction: false,
      picks: [{ pick: 1, round: 1, teamKey: T(1), playerKey: P(10), cost: null }],
    });

    const body = await run(context);

    expect(body).toMatchObject({ status: "drafted", isAuction: false });
    expect((body.picks as Json[])[0]).toMatchObject({ pick: 1, round: 1, price: null });
  });

  it("says the league hasn't drafted, reading neither names nor standings", async () => {
    const { context, getSeason, getPlayerNames } = contextWith({ isAuction: false, picks: [] });

    const body = await run(context);

    expect(body).toMatchObject({ status: "notStarted", picks: [] });
    expect(body.message).toContain("hasn't drafted");
    expect(body).not.toHaveProperty("isAuction");
    expect(getSeason).not.toHaveBeenCalled();
    expect(getPlayerNames).not.toHaveBeenCalled();
  });

  it("refuses a league that isn't the user's", async () => {
    const { context } = contextWith({ isAuction: false, picks: [] });

    await expect(run(context, "466.l.2")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("says nothing about league-specific rules for prices beyond Yahoo's", () => {
    expect(getDraftResultsTool.description).not.toMatch(/keeper|eligib/i);
  });
});
