/**
 * Where a scoring week stands and how a team's head-to-head in it ended, from
 * the league's settings and Yahoo's own pairings. Pure: no I/O, no clock.
 */
import type { LeagueSettings, MatchupPairing, TeamTable } from "./team-table";

/** Whether a scoring week is over, being played, or still to come. */
export type WeekStatus = "finished" | "in-progress" | "not-started";

/** A team's official result in a week: Yahoo's winner, or a tie. */
export type WeekOutcome = "win" | "loss" | "tie";

/** Where a week stands against the league's current week; every week of a finished league is over. */
export function weekStatus(
  settings: Pick<LeagueSettings, "currentWeek" | "isFinished">,
  week: number
): WeekStatus {
  if (week < settings.currentWeek || settings.isFinished) {
    return "finished";
  }
  return week === settings.currentWeek ? "in-progress" : "not-started";
}

/** Whether a week number is one of the league's scoring weeks. */
export function isSeasonWeek(
  settings: Pick<LeagueSettings, "startWeek" | "endWeek">,
  week: number
): boolean {
  return settings.startWeek <= week && week <= settings.endWeek;
}

/** Every scoring week of the season, first to last. */
export function allSeasonWeeks(settings: Pick<LeagueSettings, "startWeek" | "endWeek">): number[] {
  const count = Math.max(0, settings.endWeek - settings.startWeek + 1);
  return Array.from({ length: count }, (_, index) => settings.startWeek + index);
}

/** The pairing a team plays in that week's table; undefined in a bye or an undecided playoff week. */
export function pairingFor(table: TeamTable, teamKey: string): MatchupPairing | undefined {
  return table.pairings.find((pairing) => pairing.teamKeys.includes(teamKey));
}

/** A team's official result in a pairing; null while Yahoo has no winner and no tie. */
export function weekOutcome(pairing: MatchupPairing, teamKey: string): WeekOutcome | null {
  if (pairing.isTied) {
    return "tie";
  }
  if (pairing.winnerTeamKey === null) {
    return null;
  }
  return pairing.winnerTeamKey === teamKey ? "win" : "loss";
}
