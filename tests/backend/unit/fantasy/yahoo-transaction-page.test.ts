import { describe, expect, it } from "vitest";
import { YahooDailyStatsSource } from "../../../../server/fantasy/yahoo-daily-stats-source";
import { DailyStatsRequests } from "../../../../server/fantasy/yahoo/daily-stats-requests";
import { fixedClock } from "../../../support/clock";
import { silentLogger } from "../../../support/dependencies";
import { replayYahoo } from "../../../support/yahoo-recordings";

const LEAGUE = "478.l.100001";
const TRADING_TEAM = `${LEAGUE}.t.7`;
const WHOLE_LEAGUE = "daily-stats/d7-transactions-whole-league";

const leaguePath = (count: number) =>
  `/league/${LEAGUE}/transactions;types=add,drop,trade;count=${count}`;
const teamPath = (teamKey: string, count: number) =>
  `/league/${LEAGUE}/transactions;types=add,drop,trade;team_key=${teamKey};count=${count}`;

function sourceOver(recordings: Record<string, string | object>) {
  const yahoo = replayYahoo(recordings);
  const source = new YahooDailyStatsSource(
    new DailyStatsRequests(async () => yahoo, silentLogger, fixedClock())
  );
  return { yahoo, source };
}

describe("YahooDailyStatsSource transaction pages (D7)", () => {
  it("reads the newest 25 of the whole league with player and team names", async () => {
    const { yahoo, source } = sourceOver({ [leaguePath(25)]: WHOLE_LEAGUE });

    const page = await source.getTransactionPage(LEAGUE, { teamKey: null, types: "all", start: 0 });

    expect(yahoo.calls).toEqual([leaguePath(25)]);
    expect(page.start).toBe(0);
    expect(page.nextStart).toBe(25);
    expect(page.transactions).toHaveLength(25);
    expect(page.transactions[0]).toMatchObject({
      transactionKey: `${LEAGUE}.tr.159`,
      kind: "addDrop",
      players: [
        {
          playerKey: "478.p.10572",
          name: "Morez Johnson Jr.",
          move: "add",
          from: { kind: "freeAgents" },
          to: { kind: "team", teamKey: `${LEAGUE}.t.3`, teamName: "Team-5" },
        },
        {
          playerKey: "478.p.10288",
          name: "Reed Sheppard",
          move: "drop",
          from: { kind: "team", teamKey: `${LEAGUE}.t.3`, teamName: "Team-5" },
          to: { kind: "waivers" },
        },
      ],
    });
  });

  it("keeps the page's part when Yahoo sends more than the count, and ends at the last page", async () => {
    // The recording holds all 144 moves, as a feed that ignores the count would send.
    const { source } = sourceOver({ [leaguePath(150)]: WHOLE_LEAGUE });

    const page = await source.getTransactionPage(LEAGUE, {
      teamKey: null,
      types: "all",
      start: 125,
    });

    // The last 19 rows, one of them a vetoed trade.
    expect(page.transactions).toHaveLength(18);
    expect(page.nextStart).toBeNull();
  });

  it("reads one team's moves, naming both teams of a trade", async () => {
    const { yahoo, source } = sourceOver({
      [teamPath(TRADING_TEAM, 25)]: "daily-stats/d7-transactions-trading-team",
    });

    const page = await source.getTransactionPage(LEAGUE, {
      teamKey: TRADING_TEAM,
      types: "all",
      start: 0,
    });

    expect(yahoo.calls).toEqual([teamPath(TRADING_TEAM, 25)]);
    // 18 recorded rows, one of them a vetoed trade; fewer than 25, so no older page.
    expect(page.transactions).toHaveLength(17);
    expect(page.nextStart).toBeNull();
    const trade = page.transactions.find((move) => move.transactionKey === `${LEAGUE}.tr.109`);
    expect(trade?.players[0]).toMatchObject({
      name: expect.any(String),
      from: { kind: "team", teamName: expect.any(String) },
      to: { kind: "team", teamName: expect.any(String) },
    });
  });

  it.each([
    ["trades", "trade"],
    ["addsAndDrops", "add,drop"],
  ] as const)("asks Yahoo's feed of %s for types=%s", async (types, yahooTypes) => {
    const path = `/league/${LEAGUE}/transactions;types=${yahooTypes};count=25`;
    // The recording holds every kind of move, as a feed that ignored the filter would.
    const { yahoo, source } = sourceOver({ [path]: WHOLE_LEAGUE });

    const page = await source.getTransactionPage(LEAGUE, { teamKey: null, types, start: 0 });

    expect(yahoo.calls).toEqual([path]);
    expect(page.transactions).toHaveLength(25);
  });

  it.each([[7], [-25]])("refuses a page starting at %s without calling Yahoo", async (start) => {
    const { yahoo, source } = sourceOver({});

    await expect(
      source.getTransactionPage(LEAGUE, { teamKey: null, types: "all", start })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(yahoo.calls).toEqual([]);
  });

  it("refuses a team of another league without calling Yahoo", async () => {
    const { yahoo, source } = sourceOver({});

    await expect(
      source.getTransactionPage(LEAGUE, { teamKey: "478.l.1.t.1", types: "all", start: 0 })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(yahoo.calls).toEqual([]);
  });

  it("refuses a move to a team Yahoo didn't name", async () => {
    const move = {
      transaction: [
        { transaction_key: `${LEAGUE}.tr.1`, type: "add", status: "successful", timestamp: "1" },
        {
          players: {
            count: 1,
            "0": {
              player: [
                [{ player_key: "478.p.1" }, { name: { full: "A Player" } }],
                {
                  transaction_data: [
                    {
                      type: "add",
                      source_type: "freeagents",
                      destination_type: "team",
                      destination_team_key: `${LEAGUE}.t.1`,
                    },
                  ],
                },
              ],
            },
          },
        },
      ],
    };
    const body = {
      fantasy_content: {
        league: [{ league_key: LEAGUE }, { transactions: { count: 1, "0": move } }],
      },
    };
    const { source } = sourceOver({ [leaguePath(25)]: body });

    await expect(
      source.getTransactionPage(LEAGUE, { teamKey: null, types: "all", start: 0 })
    ).rejects.toMatchObject({ code: "YAHOO_UNAVAILABLE" });
  });
});
