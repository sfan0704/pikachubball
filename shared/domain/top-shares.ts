/**
 * The available players' averages with the best of them marked (FAN-229): the
 * top quarter and the top tenth in each category. It compares numbers only and
 * says nothing about whom to add.
 */
import { categoryParts, isPercentage } from "./categories";
import { perGameAverages, type PeriodTotals } from "./daily-stats";
import { statPerGame } from "./recent-form";
import { statOf } from "./stat-value";
import type { LeagueCategory } from "./team-table";
import { attemptsShownWith, type Shade } from "./unusual-game";

const TOP = { quarter: 0.25, tenth: 0.1 } as const;

/** A percentage on fewer attempts than this over the period isn't compared. */
const MIN_ATTEMPTS = 15;

/** An average, light in the top quarter and dark in the top tenth. */
export interface TopStat {
  readonly value: number | null;
  readonly shade: Shade;
}

/** Whether a player's average may count: a percentage needs its attempts. */
function isComparable(period: PeriodTotals, category: LeagueCategory): boolean {
  if (!isPercentage(category)) {
    return true;
  }
  const attempts = statOf(period.line, categoryParts(category)[1]);
  return attempts.kind === "value" && attempts.value >= MIN_ATTEMPTS;
}

/** The value a player must reach to be in the top share; null when nobody can be compared. */
function reach(sorted: readonly number[], share: number): number | null {
  return sorted.length === 0 ? null : sorted[Math.max(Math.ceil(sorted.length * share) - 1, 0)];
}

function shadesOf(
  players: ReadonlyMap<string, PeriodTotals>,
  averages: ReadonlyMap<string, Readonly<Record<string, number | null>>>,
  category: LeagueCategory
): (playerKey: string, value: number | null) => Shade {
  const comparable = new Set(
    [...players].filter(([, period]) => isComparable(period, category)).map(([key]) => key)
  );
  const sorted = [...comparable]
    .map((playerKey) => averages.get(playerKey)?.[category.statId] ?? null)
    .filter((value) => value !== null)
    .sort((a, b) => b - a);
  const [quarter, tenth] = [reach(sorted, TOP.quarter), reach(sorted, TOP.tenth)];
  return (playerKey, value) => {
    // Few turnovers or fouls mostly mean few minutes, so a category that rewards less has no top.
    if (category.direction === "lower" || !value || !comparable.has(playerKey)) {
      return 0;
    }
    if (tenth !== null && value >= tenth) {
      return 2;
    }
    return quarter !== null && value >= quarter ? 1 : 0;
  };
}

/** Each player's averages by stat id, in every category and the attempts behind a percentage. */
export function topShares(
  players: ReadonlyMap<string, PeriodTotals>,
  categories: readonly LeagueCategory[]
): ReadonlyMap<string, Readonly<Record<string, TopStat>>> {
  const averages = new Map(
    [...players].map(([playerKey, period]) => [playerKey, perGameAverages(period, categories)])
  );
  const shades = categories.map((category) => ({
    category,
    shadeOf: shadesOf(players, averages, category),
    attempts: attemptsShownWith(category, categories),
  }));
  return new Map(
    [...players].map(([playerKey, period]) => [
      playerKey,
      Object.fromEntries(
        shades.flatMap(({ category: { statId }, shadeOf, attempts }) => {
          const value = averages.get(playerKey)?.[statId] ?? null;
          const own: [string, TopStat] = [statId, { value, shade: shadeOf(playerKey, value) }];
          return attempts === null
            ? [own]
            : [own, [attempts, { value: statPerGame(period, attempts), shade: 0 }]];
        })
      ),
    ])
  );
}
