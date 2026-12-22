// The sums behind the league games capture (FAN-170): each team's games played
// per week against that week's league median, and how many team-weeks a cut-off
// fraction of the median would skip. Pure, so the capture's numbers are tested.
import { gamesPlayed, type TeamTable } from "../../shared/domain";

/** One team's week: games played as the score card shows them, and its points. */
export interface TeamWeek {
  readonly week: number;
  readonly teamKey: string;
  readonly teamName: string;
  /** Completed plus live starting-slot games; null when Yahoo's table didn't say. */
  readonly played: number | null;
  /** The week's points when the league counts PTS; null otherwise. */
  readonly points: number | null;
}

/** A team's week next to the league's median that week. */
export interface TeamWeekShare extends TeamWeek {
  readonly medianPlayed: number | null;
  /** played over the median; null when either is unknown or the median is zero. */
  readonly share: number | null;
  readonly pointsShare: number | null;
}

/** How many team-weeks fall under one cut-off fraction of the median. */
export interface CutOffCount {
  readonly fraction: number;
  readonly skipped: number;
  readonly judged: number;
}

const POINTS = "PTS";

/** Every team's week from one week's table. */
export function teamWeeks(table: TeamTable): TeamWeek[] {
  if (table.scope.kind !== "week") {
    throw new Error("A league games summary needs week tables");
  }
  const week = table.scope.week;
  const points = table.settings.categories.find((category) => category.displayName === POINTS);
  return table.teams.map((team) => ({
    week,
    teamKey: team.teamKey,
    teamName: team.teamName,
    played: team.games ? gamesPlayed(team.games).played : null,
    points: points ? (team.categoryValues[points.statId] ?? null) : null,
  }));
}

/** The median of the values; null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function ratio(value: number | null, base: number | null): number | null {
  return value === null || base === null || base === 0 ? null : value / base;
}

function known(values: readonly (number | null)[]): number[] {
  return values.filter((value): value is number => value !== null);
}

/** Each team's games and points as a share of its week's league median. */
export function weekShares(week: readonly TeamWeek[]): TeamWeekShare[] {
  const medianPlayed = median(known(week.map((team) => team.played)));
  const medianPoints = median(known(week.map((team) => team.points)));
  return week.map((team) => ({
    ...team,
    medianPlayed,
    share: ratio(team.played, medianPlayed),
    pointsShare: ratio(team.points, medianPoints),
  }));
}

/** For each fraction, the team-weeks whose games share is under it, out of those that can be judged. */
export function cutOffCounts(
  shares: readonly TeamWeekShare[],
  fractions: readonly number[]
): CutOffCount[] {
  const judged = known(shares.map((team) => team.share));
  return fractions.map((fraction) => ({
    fraction,
    skipped: judged.filter((share) => share < fraction).length,
    judged: judged.length,
  }));
}

/** The team-weeks with the lowest games share first; unknown ones last. */
export function lowestShares(shares: readonly TeamWeekShare[], count: number): TeamWeekShare[] {
  return [...shares]
    .sort((a, b) => (a.share ?? Number.POSITIVE_INFINITY) - (b.share ?? Number.POSITIVE_INFINITY))
    .slice(0, count);
}
