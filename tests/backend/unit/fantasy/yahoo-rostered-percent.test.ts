import { describe, expect, it } from "vitest";
import { YahooDailyStatsSource } from "../../../../server/fantasy/yahoo-daily-stats-source";
import { DailyStatsRequests } from "../../../../server/fantasy/yahoo/daily-stats-requests";
import { fixedClock } from "../../../support/clock";
import { silentLogger } from "../../../support/dependencies";
import { replayYahoo } from "../../../support/yahoo-recordings";

const LEAGUE = "478.l.100001";
const key = (id: number) => `478.p.${id}`;
const pathOf = (keys: readonly string[]) =>
  `/league/${LEAGUE}/players;player_keys=${keys.join(",")}/percent_owned`;

/** A body in the shape FAN-95 recorded; an undefined value is one Yahoo left out. */
function bodyOf(values: Readonly<Record<string, number | undefined>>): object {
  const entries = Object.entries(values).map(([playerKey, value], index) => [
    String(index),
    {
      player: [
        [{ player_key: playerKey }, [], { name: { full: "A Player" } }],
        {
          percent_owned: [
            { coverage_type: "week", week: 3 },
            ...(value === undefined ? [] : [{ value }]),
            { delta: "0" },
          ],
        },
      ],
    },
  ]);
  const players = Object.fromEntries([...entries, ["count", entries.length]]);
  return { fantasy_content: { league: [{ league_key: LEAGUE }, { players }] } };
}

function sourceOver(recordings: Record<string, object>) {
  const yahoo = replayYahoo(recordings);
  const source = new YahooDailyStatsSource(
    new DailyStatsRequests(async () => yahoo, silentLogger, fixedClock())
  );
  return { yahoo, source };
}

describe("YahooDailyStatsSource rostered percentages", () => {
  it("reads 30 players in two calls, in the order asked", async () => {
    const keys = Array.from({ length: 30 }, (_, index) => key(1000 + index));
    const [first, second] = [keys.slice(0, 25), keys.slice(25)];
    const all = (part: string[]) => Object.fromEntries(part.map((playerKey) => [playerKey, 90]));
    const { yahoo, source } = sourceOver({
      [pathOf(first)]: bodyOf(all([...first].reverse())),
      [pathOf(second)]: bodyOf(all(second)),
    });

    const { players } = await source.getRosteredPercents(LEAGUE, keys);

    expect(yahoo.calls).toEqual([pathOf(first), pathOf(second)]);
    expect(players.map((player) => player.playerKey)).toEqual(keys);
    expect(players[0].percent).toBe(90);
  });

  it("is null, never 0, when Yahoo leaves the number out for a player under 1%", async () => {
    const { source } = sourceOver({ [pathOf([key(1)])]: bodyOf({ [key(1)]: undefined }) });
    await expect(source.getRosteredPercents(LEAGUE, [key(1)])).resolves.toEqual({
      players: [{ playerKey: key(1), percent: null }],
    });
  });

  it("fails, rather than reading as under 1%, when Yahoo leaves a player or the block out", async () => {
    const keys = [key(1), key(2)];
    const { source } = sourceOver({ [pathOf(keys)]: bodyOf({ [key(1)]: 50 }) });
    await expect(source.getRosteredPercents(LEAGUE, keys)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    const noBlock = {
      fantasy_content: {
        league: [{}, { players: { "0": { player: [[{ player_key: key(1) }]] }, count: 1 } }],
      },
    };
    const without = sourceOver({ [pathOf([key(1)])]: noBlock });
    await expect(without.source.getRosteredPercents(LEAGUE, [key(1)])).rejects.toMatchObject({
      code: "YAHOO_UNAVAILABLE",
    });
  });
});
