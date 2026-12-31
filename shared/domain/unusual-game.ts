/**
 * What was unusual about a player's game (FAN-229): each stat against the
 * player's last 30 days, in standard deviations of one game. The cut-offs were
 * tested on every game of the 2025-26 season; 30 days was close to the best
 * average in every month, where the season average fell behind from February.
 */
import { isPercentage } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import { percentage } from "./fantasy-rules";
import { addDays } from "./nba-date";
import {
  lastDays,
  MINUTES_STAT_ID,
  statPerGame,
  totalsFromGames,
  type LoggedGame,
} from "./recent-form";
import { statOf, type StatLine } from "./stat-value";
import type { LeagueCategory } from "./team-table";
import { gameVariance, makesVariance } from "./usual-swing";

const BASELINE = {
  days: 30,
  /** With fewer games than this in the 30 days, every logged game before counts. */
  minRecentGames: 6,
  /** With fewer games than this there is no average to compare with. */
  minGames: 3,
} as const;

/** Standard deviations from the average: about 1 game in 7 passes the first, 1 in 16 the second. */
const UNUSUAL = { light: 1.5, dark: 2 } as const;

/** A percentage on fewer attempts than this says nothing. */
const MIN_ATTEMPTS = 4;

/** How strongly a cell is colored: not at all, light or dark. */
export type Shade = 0 | 1 | 2;

/** One stat of the game against the player's average. */
export interface ComparedStat {
  /** The game minus the average; null when either is unknown. A percentage is a share, so 0.1 is 10 points. */
  readonly difference: number | null;
  readonly shade: Shade;
}

/** A game's stats by stat id, and how unusual it was as a whole. */
export interface UnusualGame {
  readonly stats: Readonly<Record<string, ComparedStat>>;
  /** The standard deviations of the shaded stats added up; 0 for a normal night. */
  readonly unusualness: number;
}

/**
 * What a player averaged before a date: their games in the 30 days up to it,
 * or all their logged ones when those are too few. Null without enough games.
 */
export function recentBaseline(log: readonly LoggedGame[], before: string): PeriodTotals | null {
  const recent = totalsFromGames(log, lastDays(before, BASELINE.days));
  if (recent.gamesPlayed >= BASELINE.minRecentGames) {
    return recent;
  }
  const all = totalsFromGames(log, { from: "0000-01-01", to: addDays(before, -1) });
  return all.gamesPlayed >= BASELINE.minGames ? all : null;
}

/** The attempts to show with a percentage: none when the league counts them as a category of their own. */
export function attemptsShownWith(
  category: LeagueCategory,
  categories: readonly LeagueCategory[]
): string | null {
  if (!isPercentage(category) || category.makeup.kind !== "ratio") {
    return null;
  }
  const { bottomStatId } = category.makeup;
  return categories.some(({ statId }) => statId === bottomStatId) ? null : bottomStatId;
}

interface Compared extends ComparedStat {
  readonly spreads: number;
}

const UNKNOWN: Compared = { difference: null, shade: 0, spreads: 0 };

function shaded(difference: number, variance: number): Compared {
  const spreads = Math.abs(difference) / Math.sqrt(variance);
  const shade = spreads >= UNUSUAL.dark ? 2 : spreads >= UNUSUAL.light ? 1 : 0;
  return { difference, shade, spreads };
}

function measured(line: StatLine, statId: string): number | null {
  const value = statOf(line, statId);
  return value.kind === "value" ? value.value : null;
}

function compareCount(line: StatLine, baseline: PeriodTotals, statId: string): Compared {
  const value = measured(line, statId);
  const average = statPerGame(baseline, statId);
  return value === null || average === null
    ? UNKNOWN
    : shaded(value - average, gameVariance(statId, average));
}

function comparePercentage(
  line: StatLine,
  baseline: PeriodTotals,
  { topStatId, bottomStatId }: { topStatId: string; bottomStatId: string }
): Compared {
  const attempts = measured(line, bottomStatId);
  const value = percentage(measured(line, topStatId), attempts);
  const average = percentage(
    measured(baseline.line, topStatId),
    measured(baseline.line, bottomStatId)
  );
  if (attempts === null || value === null || average === null) {
    return UNKNOWN;
  }
  const difference = value - average;
  return attempts < MIN_ATTEMPTS
    ? { difference, shade: 0, spreads: 0 }
    : shaded(difference, makesVariance(average, attempts) / attempts ** 2);
}

function compareCategory(line: StatLine, baseline: PeriodTotals, category: LeagueCategory) {
  if (category.makeup.kind === "counting") {
    return compareCount(line, baseline, category.statId);
  }
  // Another ratio, such as A/T, has no measured swing, and its parts are usually categories too.
  return category.makeup.kind === "ratio" && isPercentage(category)
    ? comparePercentage(line, baseline, category.makeup)
    : UNKNOWN;
}

/** Minutes, every category and the attempts behind each percentage, against the player's average. */
export function unusualGame(
  line: StatLine,
  baseline: PeriodTotals,
  categories: readonly LeagueCategory[]
): UnusualGame {
  const attempts = categories
    .map((category) => attemptsShownWith(category, categories))
    .filter((statId) => statId !== null);
  const compared = new Map<string, Compared>(
    [MINUTES_STAT_ID, ...attempts].map((statId) => [statId, compareCount(line, baseline, statId)])
  );
  for (const category of categories) {
    compared.set(category.statId, compareCategory(line, baseline, category));
  }
  return {
    stats: Object.fromEntries(
      [...compared].map(([statId, { difference, shade }]) => [statId, { difference, shade }])
    ),
    unusualness: [...compared.values()].reduce(
      (sum, { shade, spreads }) => (shade === 0 ? sum : sum + spreads),
      0
    ),
  };
}
