/** How well a player shoots, as one number for twos, threes and free throws. */
import type { PeriodTotals } from "./daily-stats";
import { statOf } from "./stat-value";

/** Yahoo's stat ids behind shooting efficiency. */
const SHOOTING = { points: "12", fieldGoalAttempts: "3", freeThrowAttempts: "6" } as const;

/** The share of free throws that end a trip to the line, as true shooting % counts them. */
const FREE_THROW_WEIGHT = 0.44;

/**
 * Points per shooting attempt, halved so it reads like a percentage (true
 * shooting %), built only from stats that a standard league's game log
 * carries. Null when a stat is missing or the player took no shots.
 */
export function shootingEfficiency({ line }: PeriodTotals): number | null {
  const [points, shots, freeThrows] = [
    SHOOTING.points,
    SHOOTING.fieldGoalAttempts,
    SHOOTING.freeThrowAttempts,
  ].map((statId) => statOf(line, statId));
  if (points.kind !== "value" || shots.kind !== "value" || freeThrows.kind !== "value") {
    return null;
  }
  const attempts = 2 * (shots.value + FREE_THROW_WEIGHT * freeThrows.value);
  return attempts === 0 ? null : points.value / attempts;
}
