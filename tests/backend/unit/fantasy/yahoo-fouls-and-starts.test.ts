import { describe, expect, it } from "vitest";
import { YahooDailyStatsSource } from "../../../../server/fantasy/yahoo-daily-stats-source";
import { DailyStatsRequests } from "../../../../server/fantasy/yahoo/daily-stats-requests";
import { measured, missing } from "../../../../shared/domain";
import { fixedClock } from "../../../support/clock";
import { silentLogger } from "../../../support/dependencies";
import { replayYahoo } from "../../../support/yahoo-recordings";

const LEAGUE = "478.l.100001";
const DATE = "2026-11-06";
/** The FAN-93 sample players: a starter, one who sat out, a starter. */
const RECORDED = ["478.p.10454", "478.p.6417", "478.p.6165"];
const pathFor = (keys: readonly string[], date = DATE) =>
  `/players;player_keys=${keys.join(",")}/stats;type=date;date=${date}`;

/** A game-context players body for one date, shaped as recorded. */
function playersBody(
  players: ReadonlyArray<readonly [string, Record<string, string>]>,
  date = DATE
) {
  const entries = players.map(([playerKey, stats]) => ({
    player: [
      [{ player_key: playerKey }, []],
      {
        player_stats: {
          "0": { coverage_type: "date", date },
          stats: Object.entries(stats).map(([stat_id, value]) => ({ stat: { stat_id, value } })),
        },
      },
    ],
  }));
  return {
    fantasy_content: {
      players: { count: entries.length, ...Object.fromEntries(entries.entries()) },
    },
  };
}

function sourceOver(recordings: Readonly<Record<string, string | object>>) {
  const yahoo = replayYahoo(recordings);
  const source = new YahooDailyStatsSource(
    new DailyStatsRequests(async () => yahoo, silentLogger, fixedClock())
  );
  return { yahoo, source };
}

const readOne = (stats: Record<string, string>) => {
  const { source } = sourceOver({ [pathFor(["478.p.1"])]: playersBody([["478.p.1", stats]]) });
  return source.getFoulsAndStarts(LEAGUE, DATE, ["478.p.1"]);
};

describe("YahooDailyStatsSource fouls and starts", () => {
  it("reads fouls, fouling out and starts from the recording; a player who sat out has none", async () => {
    const { source } = sourceOver({ [pathFor(RECORDED)]: "daily-stats/d11-players-date" });

    const sat = missing("didNotPlay");
    expect(await source.getFoulsAndStarts(LEAGUE, DATE, RECORDED)).toEqual({
      date: DATE,
      players: [
        {
          playerKey: RECORDED[0],
          fouls: measured(3),
          fouledOut: measured(false),
          started: measured(true),
        },
        { playerKey: RECORDED[1], fouls: sat, fouledOut: sat, started: sat },
        {
          playerKey: RECORDED[2],
          fouls: measured(2),
          fouledOut: measured(false),
          started: measured(true),
        },
      ],
    });
  });

  it("reads a bench player who fouled out", async () => {
    const { players } = await readOne({ "0": "1", "1": "0", "2": "18", "21": "6", "22": "1" });

    expect(players[0]).toMatchObject({
      fouls: measured(6),
      fouledOut: measured(true),
      started: measured(false),
    });
  });

  it("keeps a short appearance with nothing but zeros as played, because GP is 1", async () => {
    const { players } = await readOne({ "0": "1", "1": "0", "2": "2", "21": "0", "22": "0" });

    expect(players[0]).toMatchObject({ fouls: measured(0), started: measured(false) });
  });

  it("keeps a day without a game, and a stat Yahoo left out, as missing", async () => {
    const noGame = await readOne({ "0": "-", "1": "-", "2": "-", "21": "-", "22": "-" });
    const withoutStarts = await readOne({ "0": "1", "2": "30", "21": "2", "22": "0" });

    expect(noGame.players[0].fouls).toEqual(missing("noGame"));
    expect(withoutStarts.players[0].started).toEqual(missing("unavailable"));
  });

  it("reads 30 players in two calls of 25 and 5, in the order asked", async () => {
    const keys = Array.from({ length: 30 }, (_, index) => `478.p.${index + 1}`);
    const [first, second] = [keys.slice(0, 25), keys.slice(25)];
    const body = (chunk: string[]) =>
      playersBody(chunk.map((key) => [key, { "0": "1", "1": "1", "21": "2", "22": "0" }]));
    const { yahoo, source } = sourceOver({
      [pathFor(first)]: body([...first].reverse()),
      [pathFor(second)]: body(second),
    });

    const { players } = await source.getFoulsAndStarts(LEAGUE, DATE, keys);

    expect(yahoo.calls).toEqual([pathFor(first), pathFor(second)]);
    expect(players.map((player) => player.playerKey)).toEqual(keys);
  });

  it("refuses another date's stats and a flag above 1 as unreadable", async () => {
    const key = "478.p.1";
    const { source } = sourceOver({
      [pathFor([key])]: playersBody([[key, { "0": "1", "21": "2" }]], "2026-11-05"),
    });

    await expect(source.getFoulsAndStarts(LEAGUE, DATE, [key])).rejects.toMatchObject({
      code: "YAHOO_UNAVAILABLE",
    });
    await expect(readOne({ "0": "1", "1": "2", "21": "2" })).rejects.toMatchObject({
      code: "YAHOO_UNAVAILABLE",
    });
  });

  it("is NOT_FOUND when Yahoo leaves a listed player out", async () => {
    const keys = ["478.p.1", "478.p.2"];
    const { source } = sourceOver({ [pathFor(keys)]: playersBody([[keys[0], { "0": "1" }]]) });

    await expect(source.getFoulsAndStarts(LEAGUE, DATE, keys)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("refuses a bad date or another season's player before any call", async () => {
    const { yahoo, source } = sourceOver({});

    await expect(source.getFoulsAndStarts(LEAGUE, "Nov 6", ["478.p.1"])).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(source.getFoulsAndStarts(LEAGUE, DATE, ["466.p.1"])).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(yahoo.calls).toEqual([]);
  });
});
