import { describe, expect, it } from "vitest";
import { YahooDailyStatsSource } from "../../../../server/fantasy/yahoo-daily-stats-source";
import { DailyStatsRequests } from "../../../../server/fantasy/yahoo/daily-stats-requests";
import { fixedClock } from "../../../support/clock";
import { silentLogger } from "../../../support/dependencies";
import { replayYahoo } from "../../../support/yahoo-recordings";

const LEAGUE = "478.l.100001";
const key = (id: number) => `478.p.${id}`;
const namesPath = (keys: readonly string[]) =>
  `/league/${LEAGUE}/players;player_keys=${keys.join(",")}`;

/** A league players body as Yahoo writes it: each player's properties as fragments. */
function playersBody(keys: readonly string[]): object {
  const players = Object.fromEntries([
    ...keys.map((playerKey, index) => [
      String(index),
      { player: [[{ player_key: playerKey }, [], { name: { full: `Player ${playerKey}` } }]] },
    ]),
    ["count", keys.length],
  ]);
  return { fantasy_content: { league: [{ league_key: LEAGUE }, { players }] } };
}

function sourceOver(recordings: Record<string, object>) {
  const yahoo = replayYahoo(recordings);
  const source = new YahooDailyStatsSource(
    new DailyStatsRequests(async () => yahoo, silentLogger, fixedClock())
  );
  return { yahoo, source };
}

describe("YahooDailyStatsSource player names", () => {
  it("reads 30 players' names in two calls of 25 and 5, in the order asked", async () => {
    const keys = Array.from({ length: 30 }, (_, index) => key(1000 + index));
    const [first, second] = [keys.slice(0, 25), keys.slice(25)];
    const { yahoo, source } = sourceOver({
      [namesPath(first)]: playersBody([...first].reverse()),
      [namesPath(second)]: playersBody(second),
    });

    const { players } = await source.getPlayerNames(LEAGUE, keys);

    expect(yahoo.calls).toEqual([namesPath(first), namesPath(second)]);
    expect(players.map((player) => player.playerKey)).toEqual(keys);
    expect(players[0]).toEqual({ playerKey: key(1000), name: `Player ${key(1000)}` });
  });

  it("is NOT_FOUND when Yahoo leaves a listed player out", async () => {
    const { source } = sourceOver({ [namesPath([key(1), key(2)])]: playersBody([key(1)]) });

    await expect(source.getPlayerNames(LEAGUE, [key(1), key(2)])).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("refuses a player without a name as unreadable", async () => {
    const body = {
      fantasy_content: {
        league: [{}, { players: { "0": { player: [[{ player_key: key(1) }]] }, count: 1 } }],
      },
    };
    const { source } = sourceOver({ [namesPath([key(1)])]: body });

    await expect(source.getPlayerNames(LEAGUE, [key(1)])).rejects.toMatchObject({
      code: "YAHOO_UNAVAILABLE",
    });
  });

  it("refuses players from another season before any call", async () => {
    const { yahoo, source } = sourceOver({});

    await expect(source.getPlayerNames(LEAGUE, ["466.p.1"])).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(yahoo.calls).toEqual([]);
  });
});
