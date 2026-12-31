/**
 * How much one stat usually swings from game to game (FAN-229), as a variance.
 * Measured on the 2026-27 season's ESPN box scores to December 30: 188 players
 * with 15 or more games and 22 or more minutes. For most counts the variance is
 * about the average itself; points and free throws swing more.
 */
import { MINUTES_STAT_ID } from "./recent-form";

/** The variance is `scale` times the average to the power `power`, by Yahoo stat id. */
interface Swing {
  readonly scale: number;
  readonly power: number;
}

const MEASURED: Readonly<Record<string, Swing | undefined>> = {
  // Field goal, free throw and 3-point attempts, then 3-pointers made.
  "3": { scale: 1.71, power: 0.84 },
  "6": { scale: 2.09, power: 0.98 },
  "9": { scale: 1.08, power: 0.9 },
  "10": { scale: 1.06, power: 0.98 },
  // Points, offensive, defensive and total rebounds.
  "12": { scale: 4.55, power: 0.81 },
  "13": { scale: 1.07, power: 1.13 },
  "14": { scale: 1.12, power: 0.98 },
  "15": { scale: 1.08, power: 1.06 },
  // Assists, steals, blocks, turnovers and personal fouls.
  "16": { scale: 1.06, power: 1.03 },
  "17": { scale: 1.05, power: 0.96 },
  "18": { scale: 1.06, power: 1.04 },
  "19": { scale: 0.94, power: 1.01 },
  "21": { scale: 1.33, power: 0.39 },
};

/** A count nobody measured is taken to vary like the others do. */
const TYPICAL: Swing = { scale: 1.07, power: 1 };

/** Below this the fit says nothing: a player who never blocks shots can still block one. */
const LEAST_AVERAGE = 0.3;

/** Minutes swing less the more a player plays. Nobody under 22 a game was measured, so they count as 22. */
const MINUTES = { scale: 15056, power: -1.9, leastAverage: 22 } as const;

/** One game's variance in a count or in minutes, for a player with this average. */
export function gameVariance(statId: string, average: number): number {
  if (statId === MINUTES_STAT_ID) {
    return MINUTES.scale * Math.max(average, MINUTES.leastAverage) ** MINUTES.power;
  }
  const { scale, power } = MEASURED[statId] ?? TYPICAL;
  return scale * Math.max(average, LEAST_AVERAGE) ** power;
}

/** The variance of the makes in this many attempts; a shooter is never taken as certain to hit or miss. */
export function makesVariance(share: number, attempts: number): number {
  const likely = Math.min(Math.max(share, 0.05), 0.95);
  return attempts * likely * (1 - likely);
}
