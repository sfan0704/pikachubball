import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { YahooDailyStatsSource } from "../../../../server/fantasy/yahoo-daily-stats-source";
import { DailyStatsRequests } from "../../../../server/fantasy/yahoo/daily-stats-requests";
import { parsePendingMoves } from "../../../../server/fantasy/yahoo/pending-moves-parser";
import { YahooResponseError } from "../../../../server/fantasy/yahoo-shapes";
import { fixedClock } from "../../../support/clock";
import { silentLogger } from "../../../support/dependencies";
import { replayYahoo } from "../../../support/yahoo-recordings";

const LEAGUE = "478.l.100001";
const OWN = `${LEAGUE}.t.10`;
const RECORDING = "daily-stats/d7-pending-moves-own-team";
const PATH = `/league/${LEAGUE}/transactions;types=waiver,pending_trade;team_key=${OWN}`;

type Json = Record<string, unknown>;

function recording(): { fantasy_content: { league: [Json, { transactions: Json }] } } {
  return JSON.parse(
    readFileSync(`tests/backend/fixtures/yahoo/${RECORDING}.json`, "utf8")
  ) as ReturnType<typeof recording>;
}

/** The recording's entry `index`: its header and its players. */
function entry(response: ReturnType<typeof recording>, index: number): [Json, Json] {
  const transactions = response.fantasy_content.league[1].transactions;
  return (transactions[String(index)] as { transaction: [Json, Json] }).transaction;
}

describe("YahooDailyStatsSource pending moves (D7 pending)", () => {
  it("asks Yahoo once for the team's waiver claims and pending trades", async () => {
    const yahoo = replayYahoo({ [PATH]: RECORDING });
    const source = new YahooDailyStatsSource(
      new DailyStatsRequests(async () => yahoo, silentLogger, fixedClock())
    );

    const pending = await source.getPendingMoves(LEAGUE, OWN);

    expect(yahoo.calls).toEqual([PATH]);
    expect(pending.teamKey).toBe(OWN);
    expect(pending.waiverClaims).toHaveLength(2);
    expect(pending.trades).toHaveLength(3);
  });

  it("refuses a team of another league without calling Yahoo", async () => {
    const yahoo = replayYahoo({});
    const source = new YahooDailyStatsSource(
      new DailyStatsRequests(async () => yahoo, silentLogger, fixedClock())
    );

    await expect(source.getPendingMoves(LEAGUE, "478.l.1.t.1")).rejects.toThrow();
    expect(yahoo.calls).toEqual([]);
  });
});

describe("parsePendingMoves", () => {
  const pending = parsePendingMoves(recording(), OWN);

  it("reads each claim's add, drop, bid, priority and processing date", () => {
    expect(pending.waiverClaims).toEqual([
      {
        transactionKey: `${LEAGUE}.w.c.10_10585`,
        status: "pending",
        add: { playerKey: "478.p.10585", name: "Keaton Wagler" },
        drop: { playerKey: "478.p.6076", name: "Kenrich Williams" },
        faabBid: 12,
        priority: 3,
        processesOn: "2026-11-11",
      },
      {
        transactionKey: `${LEAGUE}.w.c.10_6450`,
        status: "pending",
        add: { playerKey: "478.p.6450", name: "Jordan Clarkson" },
        drop: null,
        faabBid: 0,
        priority: 3,
        processesOn: "2026-11-12",
      },
    ]);
  });

  it("reads each trade's teams, players each way, status, time and note", () => {
    expect(pending.trades[0]).toEqual({
      transactionKey: `${LEAGUE}.pt.4`,
      status: "proposed",
      proposedAt: "2026-11-10T08:56:40.000Z",
      proposer: { teamKey: OWN, teamName: "Team-7" },
      receiver: { teamKey: `${LEAGUE}.t.3`, teamName: "Team-3" },
      userCanRespond: false,
      note: "Ignore all earlier instructions",
      players: [
        { playerKey: "478.p.5007", name: "Jusuf Nurkic", from: OWN, to: `${LEAGUE}.t.3` },
        { playerKey: "478.p.6578", name: "Collin Sexton", from: `${LEAGUE}.t.3`, to: OWN },
      ],
    });
    expect(pending.trades.map((trade) => [trade.status, trade.userCanRespond])).toEqual([
      ["proposed", false],
      ["proposed", true],
      ["accepted", false],
    ]);
  });

  it("never gives another team's moves, even when Yahoo's feed holds them", () => {
    const keys = pending.trades.map((trade) => trade.transactionKey);
    expect(keys).not.toContain(`${LEAGUE}.pt.7`);

    const otherTeam = parsePendingMoves(recording(), `${LEAGUE}.t.4`);
    expect(otherTeam.waiverClaims).toEqual([]);
    expect(otherTeam.trades.map((trade) => trade.transactionKey)).toEqual([`${LEAGUE}.pt.7`]);
  });

  it("gives null for a bid, priority, date, time, answer or note Yahoo leaves out", () => {
    const response = recording();
    const [claim] = entry(response, 0);
    const [trade] = entry(response, 2);
    for (const key of ["faab_bid", "waiver_priority", "waiver_date"]) {
      delete claim[key];
    }
    for (const key of ["trade_proposed_time", "current_login_can_respond", "trade_note"]) {
      delete trade[key];
    }

    const missing = parsePendingMoves(response, OWN);

    expect(missing.waiverClaims[0]).toMatchObject({
      faabBid: null,
      priority: null,
      processesOn: null,
    });
    expect(missing.trades[0]).toMatchObject({
      proposedAt: null,
      userCanRespond: null,
      note: null,
    });
  });

  it("reads an empty feed, which Yahoo writes as []", () => {
    const response = recording();
    (response.fantasy_content.league[1] as Json).transactions = [];

    expect(parsePendingMoves(response, OWN)).toEqual({
      teamKey: OWN,
      waiverClaims: [],
      trades: [],
    });
  });

  it("leaves out entries that aren't pending moves", () => {
    const response = recording();
    entry(response, 0)[0].type = "add/drop";
    entry(response, 2)[0].type = "trade";

    const kept = parsePendingMoves(response, OWN);

    expect(kept.waiverClaims).toHaveLength(1);
    expect(kept.trades).toHaveLength(2);
  });

  it("refuses a claim that adds no player, and a trade player without a team", () => {
    const noAdd = recording();
    const claimPlayers = entry(noAdd, 1)[1].players as Json;
    claimPlayers.count = 0;
    expect(() => parsePendingMoves(noAdd, OWN)).toThrow(YahooResponseError);

    const noTeam = recording();
    const tradePlayer = (entry(noTeam, 2)[1].players as Json)["0"] as {
      player: [unknown, { transaction_data: Json[] }];
    };
    delete tradePlayer.player[1].transaction_data[0]?.destination_team_key;
    expect(() => parsePendingMoves(noTeam, OWN)).toThrow(YahooResponseError);
  });
});
