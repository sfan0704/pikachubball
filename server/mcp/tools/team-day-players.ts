import type { TeamDayResponse } from "../../../shared/api/daily-stats";
import { NotFoundError } from "../../../shared/api/errors";
import { lineWithGame, type LeagueCategory, type PlayerDay } from "../../../shared/domain";
import { getTeamDays, getWeeks, type DailyStatsAccess } from "../../services/daily-stats-service";
import type { GamesOnDate } from "../game-logs";
import { gameOut, lineValues } from "../tool-values";

/** The scoring week holding today, and each listed team's days in it so far, in the order asked. */
export async function weekToDate(
  access: DailyStatsAccess,
  leagueKey: string,
  teamKeys: readonly string[],
  today: string
) {
  const { weeks, fetchedAt } = await getWeeks(access, leagueKey);
  const bounds = weeks.find(({ start, end }) => start <= today && today <= end);
  if (bounds === undefined) {
    throw new NotFoundError("A scoring week holding today");
  }
  const ranges = await Promise.all(
    teamKeys.map((team) => getTeamDays(access, leagueKey, team, { from: bounds.start, to: today }))
  );
  return {
    fetchedAt: [fetchedAt, ...ranges.map((range) => range.fetchedAt)],
    week: { week: bounds.week, start: bounds.start, end: bounds.end },
    ranges,
  };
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
 * line on a date whose game is still to come reads as not yet played, and a
 * short appearance with no stats as played (`lineWithGame`). Injury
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
      stats: lineValues(lineWithGame(line, game), categories),
    };
  });
}
