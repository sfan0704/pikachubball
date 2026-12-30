/**
 * Players' game logs for tools: one read, from which a date's game, trends
 * and the last days' totals can all be taken without asking Yahoo again.
 */
import { MAX_PLAYERS_PER_REQUEST, type GameLogsResponse } from "../../shared/api/daily-stats";
import type { NbaGame } from "../../shared/api/daily-stats-values";
import { getGameLogs, type DailyStatsAccess } from "../services/daily-stats-service";

/** Each player's game log, by player key, and when the logs were read. */
export interface GameLogsRead {
  readonly fetchedAt: readonly string[];
  readonly byPlayer: ReadonlyMap<string, GameLogsResponse["players"][number]>;
}

/** Each player's game on a date (null for none), and when the game logs were read. */
export interface GamesOnDate {
  readonly fetchedAt: readonly string[];
  readonly byPlayer: ReadonlyMap<string, NbaGame | null>;
}

/** The listed players' game logs, read in requests of at most 50 players. */
export async function readGameLogs(
  access: DailyStatsAccess,
  leagueKey: string,
  playerKeys: readonly string[]
): Promise<GameLogsRead> {
  const chunks: string[][] = [];
  for (let index = 0; index < playerKeys.length; index += MAX_PLAYERS_PER_REQUEST) {
    chunks.push(playerKeys.slice(index, index + MAX_PLAYERS_PER_REQUEST));
  }
  const logs = await Promise.all(chunks.map((keys) => getGameLogs(access, leagueKey, keys)));
  return {
    fetchedAt: logs.map((log) => log.fetchedAt),
    byPlayer: new Map(logs.flatMap((log) => log.players.map((entry) => [entry.playerKey, entry]))),
  };
}

/** Each player's game on one date, from game logs already read. */
export function gamesOnDate(logs: GameLogsRead, date: string): GamesOnDate {
  return {
    fetchedAt: logs.fetchedAt,
    byPlayer: new Map(
      [...logs.byPlayer].map(([playerKey, log]) => [
        playerKey,
        log.games.find((game) => game.date === date) ?? null,
      ])
    ),
  };
}
