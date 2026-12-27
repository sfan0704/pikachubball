/**
 * The player filters Yahoo can't apply: NBA team, the days a team must play,
 * and games left this scoring week. They depend only on a player's NBA team,
 * so the league schedule alone can tell when no player on any page can pass;
 * the Players screen and the agents' search_players share this rule.
 */
import type { TeamSchedule } from "./nba-schedule";

/** A day a team must play on: tonight, tomorrow, or both (back-to-back). */
export type ScheduleDay = "tonight" | "tomorrow" | "backToBack";

/** What a player's NBA team must fit. */
export interface TeamFilter {
  /** An NBA team abbreviation, or null for every team. */
  readonly nbaTeam: string | null;
  /** Every day the team must play on; empty for any day. */
  readonly plays: readonly ScheduleDay[];
  /** At least this many games left this scoring week; 0 for any. */
  readonly minGamesLeft: number;
}

/** Whether the filter needs the schedule: a day to play on or a games-left minimum. */
export function needsSchedule(filter: TeamFilter): boolean {
  return filter.plays.length > 0 || filter.minGamesLeft > 0;
}

/** Whether an NBA team's players pass the filter; a team missing from the schedule fails any schedule filter. */
export function teamFits(
  nbaTeam: string,
  schedule: TeamSchedule | undefined,
  filter: TeamFilter
): boolean {
  if (filter.nbaTeam !== null && nbaTeam !== filter.nbaTeam) {
    return false;
  }
  if (!needsSchedule(filter)) {
    return true;
  }
  return (
    schedule !== undefined &&
    schedule.gamesLeftThisWeek >= filter.minGamesLeft &&
    filter.plays.every((day) => schedule[day])
  );
}

/**
 * Whether no player on any page can pass the filter: no team in the schedule
 * fits it, and teams missing from the schedule fail every schedule filter.
 * False before the schedule is known (empty), when it can't be told yet.
 */
export function noTeamFits(
  schedules: ReadonlyMap<string, TeamSchedule>,
  filter: TeamFilter
): boolean {
  if (!needsSchedule(filter) || schedules.size === 0) {
    return false;
  }
  return !Array.from(schedules).some(([nbaTeam, schedule]) => teamFits(nbaTeam, schedule, filter));
}
