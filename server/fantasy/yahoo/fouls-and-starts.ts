import { z } from "zod";
import { NotFoundError } from "../../../shared/api/errors";
import { dateSchema, playerKeySchema } from "../../../shared/api/daily-stats-values";
import { statOf, type CountValue, type StatLine } from "../../../shared/domain";
import type { FoulsAndStarts } from "../daily-stats-source";
import { fragments, indexed, parseYahoo, YahooResponseError } from "../yahoo-shapes";
import type { DailyStatsRequests } from "./daily-stats-requests";
import { yahooDateLine } from "./stat-value-parsers";

/** Yahoo's stat ids for the three facts; both flags are counts of 0 or 1 on a single date. */
const STARTED_STAT_ID = "1";
const FOULS_STAT_ID = "21";
const FOULED_OUT_STAT_ID = "22";

const playersOnDateBody = z.object({
  fantasy_content: z.object({
    players: indexed(
      z.object({
        player: fragments(
          z.object({
            player_key: playerKeySchema,
            player_stats: z.object({
              "0": z.object({ date: dateSchema }),
              stats: yahooDateLine,
            }),
          })
        ),
      })
    ),
  }),
});

type PlayerOnDate = z.infer<typeof playersOnDateBody>["fantasy_content"]["players"][number];

/** A 0-or-1 count of one date as yes or no; any other number can't be right. */
function flag(value: CountValue): FoulsAndStarts["players"][number]["started"] {
  if (value.kind !== "value") {
    return value;
  }
  if (value.value > 1) {
    throw new YahooResponseError(["fouls and starts: a flag for one date is above 1"]);
  }
  return { kind: "value", value: value.value === 1 };
}

function factsOf(line: StatLine) {
  return {
    fouls: statOf(line, FOULS_STAT_ID),
    fouledOut: flag(statOf(line, FOULED_OUT_STAT_ID)),
    started: flag(statOf(line, STARTED_STAT_ID)),
  };
}

function parsePlayersOnDate(body: unknown, date: string): PlayerOnDate["player"][] {
  const players = parseYahoo(playersOnDateBody, body).fantasy_content.players.map(
    ({ player }) => player
  );
  if (players.some((player) => player.player_stats["0"].date !== date)) {
    throw new YahooResponseError(["fouls and starts: not the date asked for"]);
  }
  return players;
}

/**
 * D11: each player's fouls, whether they fouled out and whether they started,
 * on one date; one call per 25 players. The game-context call (no /league
 * prefix) sends every NBA stat, so it works whatever the league scores.
 * Players come back in the order asked; one Yahoo leaves out is NOT_FOUND.
 */
export async function readFoulsAndStarts(
  requests: DailyStatsRequests,
  date: string,
  playerKeys: readonly string[]
): Promise<FoulsAndStarts> {
  const bodies = await requests.getForPlayers(
    "fouls and starts",
    playerKeys,
    (chunk) => `/players;player_keys=${chunk.join(",")}/stats;type=date;date=${date}`
  );
  const byKey = new Map(
    bodies
      .flatMap((body) => parsePlayersOnDate(body, date))
      .map((player) => [player.player_key, player.player_stats.stats] as const)
  );
  const players = playerKeys.map((playerKey) => {
    const line = byKey.get(playerKey);
    if (line === undefined) {
      throw new NotFoundError("Player");
    }
    return { playerKey, ...factsOf(line) };
  });
  return { date, players };
}
