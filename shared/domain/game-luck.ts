/**
 * How much one game varies around a player's average in a category (FAN-250),
 * as a variance: scale × average ^ power. Measured on all 1,235 games of the
 * 2025-26 season, over the players with 25 or more games (ESPN box scores).
 *
 * `usual-swing.ts` measures the same thing for another question, whether one
 * game was unusual, on regulars of the current season. These constants are the
 * ones the win chances were tested with, so the two stay apart.
 */
import type { LeagueCategory } from "./team-table";

/** The variance is `scale` times the average to the power `power`. */
interface Luck {
  readonly scale: number;
  readonly power: number;
}

const COUNTS: Readonly<Record<string, Luck | undefined>> = {
  // Minutes swing less the more a player plays.
  "2": { scale: 110.147176, power: -0.286138 },
  // Field goals, free throws and 3-pointers, attempted then made.
  "3": { scale: 2.821102, power: 0.76446 },
  "4": { scale: 1.681976, power: 0.854911 },
  "6": { scale: 2.249072, power: 1.009133 },
  "7": { scale: 1.982638, power: 1.038081 },
  "9": { scale: 1.400706, power: 0.922098 },
  "10": { scale: 1.224815, power: 0.978252 },
  // Points, offensive, defensive and total rebounds.
  "12": { scale: 4.868614, power: 0.858295 },
  "13": { scale: 1.211023, power: 1.103229 },
  "14": { scale: 1.420351, power: 0.955045 },
  "15": { scale: 1.585269, power: 0.971467 },
  // Assists, steals, blocks, turnovers and personal fouls.
  "16": { scale: 1.348172, power: 1.001508 },
  "17": { scale: 1.086952, power: 0.933365 },
  "18": { scale: 1.158455, power: 1.05388 },
  "19": { scale: 1.089699, power: 0.942073 },
  "21": { scale: 1.192726, power: 0.670441 },
};

/**
 * For a ratio: the variance of the top less the league's rate times the
 * bottom, such as makes above the usual makes on the same attempts, by the
 * average of the bottom stat.
 */
const RATIOS: Readonly<Record<string, Luck | undefined>> = {
  "5": { scale: 0.260333, power: 0.945792 },
  "8": { scale: 0.195871, power: 0.942559 },
  "11": { scale: 0.201209, power: 1.064392 },
  "20": { scale: 5.716558, power: 0.969832 },
};

/** Games played and started, foul-outs, ejections, double- and triple-doubles happen at most once a game. */
const ONCE_A_GAME: ReadonlySet<string> = new Set(["0", "1", "22", "24", "27", "28"]);

/** Technical and flagrant fouls weren't measured: a rare count varies by its own average. */
const RARE: Luck = { scale: 1, power: 1 };

/** A player who never blocks shots can still block one. */
const LEAST_AVERAGE = 0.1;

/**
 * One game's variance in a category for a player with this average: of the
 * category's own stat, or of a ratio's bottom stat (attempts for a percentage).
 */
export function gameLuck({ statId, makeup }: LeagueCategory, average: number): number {
  if (ONCE_A_GAME.has(statId)) {
    return Math.max(average * (1 - average), 0);
  }
  const { scale, power } = (makeup.kind === "ratio" ? RATIOS : COUNTS)[statId] ?? RARE;
  return scale * Math.max(average, LEAST_AVERAGE) ** power;
}
