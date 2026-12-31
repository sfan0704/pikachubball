/**
 * Which of a player's stats stood out in one game (FAN-229): the categories
 * furthest from the season average, measured against how much one game usually
 * moves. A box score count varies by about the square root of its average, and a
 * percentage by its attempts, so a fifth block says more than a fifth rebound.
 */
import { isPercentage } from "./categories";
import { REPORT_CUTOFFS } from "./report-cutoffs";
import type { LeagueCategory } from "./team-table";

const POINTS = "12";

/** A category's value in one game; a ratio also has its two parts. */
export interface GameStat {
  readonly value: number | null;
  readonly numerator?: number;
  readonly denominator?: number;
}

/** A category that was far from the player's average in the game. */
export interface StandoutStat {
  readonly category: LeagueCategory;
  readonly game: GameStat & { readonly value: number };
  readonly average: number;
  /** In the category's direction: many turnovers are worse. */
  readonly tone: "better" | "worse";
}

/** The stats that stood out, furthest first, and whether every category could be compared. */
export interface StatNight {
  readonly standouts: readonly StandoutStat[];
  readonly complete: boolean;
}

/** How far a game usually lands from the average; null when this game can't say. */
function usualSpread(
  category: LeagueCategory,
  { denominator }: GameStat,
  average: number
): number | null {
  if (isPercentage(category)) {
    return denominator === undefined ? null : Math.sqrt((average * (1 - average)) / denominator);
  }
  // Points come two or three at a time, so they swing more than single counts.
  return Math.sqrt(average * (category.statId === POINTS ? REPORT_CUTOFFS.standoutPointsSwing : 1));
}

/** Whether the game is too small a sample to stand out, however unusual it looks. */
function isTooSmall(category: LeagueCategory, game: GameStat, difference: number): boolean {
  return isPercentage(category)
    ? (game.denominator ?? 0) < REPORT_CUTOFFS.standoutMinAttempts
    : Math.abs(difference) < REPORT_CUTOFFS.standoutMinCount;
}

/** Counts and percentages. Another ratio, such as A/T, has no usual spread, and its parts are categories of their own. */
function isComparable(category: LeagueCategory): boolean {
  return category.makeup.kind === "counting" || isPercentage(category);
}

/** One category's game: usual, unknown when a number is missing, or how far it stood out. */
type Compared = "usual" | "unknown" | { readonly stat: StandoutStat; readonly spreads: number };

function compare(
  category: LeagueCategory,
  game: GameStat,
  average: number | null | undefined
): Compared {
  // No attempts is a measured nothing, not a missing number.
  if (game.denominator === 0) {
    return "usual";
  }
  if (game.value === null || average === null || average === undefined) {
    return "unknown";
  }
  const spread = usualSpread(category, game, average);
  if (spread === null) {
    return "unknown";
  }
  const difference = game.value - average;
  // A spread of zero is a category the player never records, or never misses.
  const spreads = spread === 0 ? Number.MAX_VALUE : Math.abs(difference) / spread;
  if (isTooSmall(category, game, difference) || spreads < REPORT_CUTOFFS.standoutSpreads) {
    return "usual";
  }
  const tone = difference > 0 === (category.direction === "higher") ? "better" : "worse";
  return { stat: { category, game: { ...game, value: game.value }, average, tone }, spreads };
}

/** The game's stats that were far from the season averages, by stat id. */
export function statNight(
  categories: readonly LeagueCategory[],
  game: Readonly<Record<string, GameStat | undefined>>,
  season: Readonly<Record<string, GameStat | undefined>>
): StatNight {
  const compared = categories
    .filter(isComparable)
    .map((category) =>
      compare(category, game[category.statId] ?? { value: null }, season[category.statId]?.value)
    );
  return {
    standouts: compared
      .filter((result) => typeof result === "object")
      .sort((a, b) => b.spreads - a.spreads)
      .map(({ stat }) => stat),
    complete: !compared.includes("unknown"),
  };
}
