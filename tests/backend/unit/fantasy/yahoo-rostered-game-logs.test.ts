import { describe, expect, it } from "vitest";
import { YahooDailyStatsSource } from "../../../../server/fantasy/yahoo-daily-stats-source";
import { DailyStatsRequests } from "../../../../server/fantasy/yahoo/daily-stats-requests";
import { MAX_ROSTERED_PAGES } from "../../../../server/fantasy/yahoo/rostered-game-logs";
import { fixedClock } from "../../../support/clock";
import { silentLogger } from "../../../support/dependencies";
import { replayYahoo, yahooRecording } from "../../../support/yahoo-recordings";

const LEAGUE = "478.l.100001";
/** The FAN-92 status=T pages: 25 rostered players each. */
const FIRST = "daily-stats/d6-status-t-start-0";
const SECOND = "daily-stats/d6-status-t-start-25";

function pagePath(start: number): string {
  return `/league/${LEAGUE}/players;status=T;start=${start};count=25;out=game_log`;
}

/** A recorded page with every player key moved by `shift`, so pages hold different players. */
function shifted(recording: string, shift: number): object {
  const text = JSON.stringify(yahooRecording(recording)).replace(
    /"player_key":"(\d+)\.p\.(\d+)"/g,
    (_, game: string, id: string) => `"player_key":"${game}.p.${Number(id) + shift}"`
  );
  return JSON.parse(text) as object;
}

/** A recorded page cut to its first `size` players: the last page of a league. */
function short(page: object, size: number): object {
  const body = JSON.parse(JSON.stringify(page)) as {
    fantasy_content: { league: [unknown, { players: Record<string, unknown> }] };
  };
  const players = body.fantasy_content.league[1].players;
  for (let index = size; index < Number(players.count); index += 1) {
    delete players[String(index)];
  }
  players.count = size;
  return body;
}

function sourceOver(pages: readonly (string | object)[]) {
  const yahoo = replayYahoo(
    Object.fromEntries(pages.map((body, index) => [pagePath(index * 25), body]))
  );
  const source = new YahooDailyStatsSource(
    new DailyStatsRequests(async () => yahoo, silentLogger, fixedClock())
  );
  return { yahoo, source };
}

describe("Yahoo rostered game logs", () => {
  it("reads every rostered player's name, team and game log until a short page", async () => {
    const { yahoo, source } = sourceOver([FIRST, SECOND, short(shifted(FIRST, 900000), 3)]);
    const { players, complete } = await source.getRosteredGameLogs(LEAGUE);
    expect(yahoo.calls).toEqual([pagePath(0), pagePath(25), pagePath(50)]);
    expect(complete).toBe(true);
    expect(players).toHaveLength(53);
    expect(new Set(players.map((player) => player.playerKey)).size).toBe(53);
    for (const player of players) {
      expect(player.name.length).toBeGreaterThan(0);
      expect(player.games.length).toBeGreaterThan(0);
    }
  });

  it("stops when a page brings no new player, so a repeating feed can't run on", async () => {
    const { yahoo, source } = sourceOver([FIRST, FIRST, FIRST]);
    const { players, complete } = await source.getRosteredGameLogs(LEAGUE);
    expect(yahoo.calls).toHaveLength(2);
    expect(players).toHaveLength(25);
    expect(complete).toBe(true);
  });

  it(`never reads more than ${MAX_ROSTERED_PAGES} pages, and says the list is cut short`, async () => {
    const pages = Array.from({ length: MAX_ROSTERED_PAGES + 2 }, (_, index) =>
      shifted(FIRST, index * 100000)
    );
    const { yahoo, source } = sourceOver(pages);
    const { players, complete } = await source.getRosteredGameLogs(LEAGUE);
    expect(yahoo.calls).toHaveLength(MAX_ROSTERED_PAGES);
    expect(players).toHaveLength(MAX_ROSTERED_PAGES * 25);
    expect(complete).toBe(false);
  });

  it("refuses a malformed league key before any call", async () => {
    const { yahoo, source } = sourceOver([FIRST]);
    await expect(source.getRosteredGameLogs("not-a-league")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(yahoo.calls).toHaveLength(0);
  });
});
