import { MAX_PLAYERS_PER_REQUEST, type TeamDayResponse } from "../../../shared/api/daily-stats";
import type { NbaGame } from "../../../shared/api/daily-stats-values";
import { lineWithGame, type LeagueCategory, type PlayerDay } from "../../../shared/domain";
import { getGameLogs, type DailyStatsAccess } from "../../services/daily-stats-service";
import { gameOut, lineValues } from "../tool-values";

/** Each player's game on a date (null for none), and when the game logs were read. */
export interface GamesOnDate {
  readonly fetchedAt: readonly string[];
  readonly byPlayer: ReadonlyMap<string, NbaGame | null>;
}

/** The listed players' games on a date, from their game logs, read in requests of at most 50 players. */
export async function gamesOn(
  access: DailyStatsAccess,
  leagueKey: string,
  playerKeys: readonly string[],
  date: string
): Promise<GamesOnDate> {
  const chunks: string[][] = [];
  for (let index = 0; index < playerKeys.length; index += MAX_PLAYERS_PER_REQUEST) {
    chunks.push(playerKeys.slice(index, index + MAX_PLAYERS_PER_REQUEST));
  }
  const logs = await Promise.all(chunks.map((keys) => getGameLogs(access, leagueKey, keys)));
  const byPlayer = new Map(
    logs.flatMap((log) =>
      log.players.map((entry) => [
        entry.playerKey,
        entry.games.find((game) => game.date === date) ?? null,
      ])
    )
  );
  return { fetchedAt: logs.map((log) => log.fetchedAt), byPlayer };
}

/** The players' days of one team, as the counting rules take them. */
export function playerDays(days: readonly Omit<TeamDayResponse, "fetchedAt">[]): PlayerDay[] {
  return days.flatMap((day) =>
    day.players.map(({ player, slot, isStartingSlot, line }) => ({
      playerKey: player.playerKey,
      date: day.date,
      slot,
      isStartingSlot,
      line,
    }))
  );
}

/** Every player key on the team days, each once. */
export function rosterKeys(days: readonly Pick<TeamDayResponse, "players">[]): string[] {
  return [...new Set(days.flatMap((day) => day.players.map(({ player }) => player.playerKey)))];
}

/**
 * A team's roster on a date as tools give it: each player's selected position (slot), whether it
 * counted, their line in the league's categories and their game. A no-game
 * line on a date whose game is still to come reads as not yet played. Injury
 * status is today's, so it is given only for today.
 */
export function rosterOn(
  day: TeamDayResponse,
  games: GamesOnDate,
  categories: readonly LeagueCategory[],
  isToday: boolean
) {
  return day.players.map(({ player, slot, isStartingSlot, line }) => {
    const game = games.byPlayer.get(player.playerKey);
    return {
      playerKey: player.playerKey,
      name: player.name,
      nbaTeam: player.nbaTeam,
      eligiblePositions: player.positions,
      selectedPosition: slot,
      starting: isStartingSlot,
      ...(isToday ? { injury: player.injuryToday } : {}),
      game: game ? { opponent: game.opponent, home: game.isHome, ...gameOut(game.state) } : null,
      stats: lineValues(lineWithGame(line, game?.state), categories),
    };
  });
}
