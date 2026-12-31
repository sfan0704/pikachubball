/**
 * Why a team is ahead or behind this week, and where the week is heading
 * (FAN-229). The difference so far splits into what the games played would
 * bring at everyone's average, and how players did against it. The rest of the
 * week adds each starter's average for the games left: a pace, not a projection.
 */
import { categoryTotal, isPercentage, partsOfAll, type StatTotals } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import { addTotals, sumKnown } from "./projected-totals";
import { statPerGame } from "./recent-form";
import { appearance, statOf, type StatLine } from "./stat-value";
import type { LeagueCategory } from "./team-table";
import { gameVariance, makesVariance } from "./usual-swing";

/** A final difference this many standard deviations of the games left rarely turns. */
const DECIDED_SPREADS = 1.5;

/** One game a player started for the team this week. */
export interface CountedGame {
  readonly line: StatLine;
  /** The player's average; null when there is none, and the game then counts as an average one. */
  readonly baseline: PeriodTotals | null;
  /** A game still being played is judged only once it is over. */
  readonly live: boolean;
}

/** A starter's games still to come this week. */
export interface AheadGames {
  readonly baseline: PeriodTotals | null;
  readonly games: number;
}

/** One team's week. */
export interface WeekSide {
  readonly counted: readonly CountedGame[];
  readonly ahead: readonly AheadGames[];
}

type Result = "win" | "loss" | "tie" | "unavailable";

/** One category's differences, the team's value minus the opponent's, rounded as they print; null where a side has no value. */
export interface CategoryDiff {
  readonly total: number | null;
  readonly fromGames: number | null;
  readonly fromPlay: number | null;
  readonly toCome: number | null;
  readonly final: number | null;
  /** Who leads now, and who would at the end, from the team's side. */
  readonly result: Result;
  readonly finalResult: Result;
  /** Whether the games left rarely turn the final difference, without adding players. */
  readonly decided: boolean;
}

/** Every category's differences by stat id. */
export type WeekDiff = Readonly<Record<string, CategoryDiff>>;

/** A team's totals by stat id: so far, at average for the same games, and to come. */
interface SideTotals {
  readonly now: StatTotals;
  readonly expected: StatTotals;
  readonly toCome: StatTotals;
  /** The variance of each stat over the games to come. */
  readonly variance: Readonly<Record<string, number>>;
}

function countOf(line: StatLine, statId: string): number | null {
  const value = statOf(line, statId);
  return value.kind === "value" ? value.value : null;
}

function averageOf(baseline: PeriodTotals | null, statId: string): number | null {
  return baseline === null ? null : statPerGame(baseline, statId);
}

/** What a live game may still bring: the average less what is already there. */
function restOf({ line, baseline }: CountedGame, statId: string): number {
  return Math.max((averageOf(baseline, statId) ?? 0) - (countOf(line, statId) ?? 0), 0);
}

/** The games to come of one stat, live ones included; a starter without an average adds nothing. */
function toComeOf({ counted, ahead }: WeekSide, statId: string) {
  const later = ahead.map(({ baseline, games }) => {
    const average = averageOf(baseline, statId);
    return average === null
      ? { total: 0, variance: 0 }
      : { total: average * games, variance: gameVariance(statId, average) * games };
  });
  const live = counted
    .filter((game) => game.live)
    .map((game) => {
      const total = restOf(game, statId);
      return { total, variance: total === 0 ? 0 : gameVariance(statId, total) };
    });
  return [...later, ...live].reduce(
    (sum, { total, variance }) => ({
      total: sum.total + total,
      variance: sum.variance + variance,
    }),
    { total: 0, variance: 0 }
  );
}

function sideTotals({ counted, ahead }: WeekSide, categories: readonly LeagueCategory[]) {
  const played = counted.filter(({ line }) => appearance(line) !== "didNotPlay");
  const byStat = <T>(valueOf: (statId: string) => T): Record<string, T> =>
    Object.fromEntries(partsOfAll(categories).map((statId) => [statId, valueOf(statId)]));
  const toCome = byStat((statId) => toComeOf({ counted: played, ahead }, statId));
  return {
    now: byStat((statId) => sumKnown(played.map(({ line }) => countOf(line, statId)))),
    expected: byStat((statId) =>
      sumKnown(
        played.map(({ line, baseline, live }) => {
          const actual = countOf(line, statId);
          return live ? actual : (averageOf(baseline, statId) ?? actual);
        })
      )
    ),
    toCome: byStat((statId) => toCome[statId].total),
    variance: byStat((statId) => toCome[statId].variance),
  } satisfies SideTotals;
}

/** The variance of a category's final value from the games to come. */
function finalVariance({ now, toCome, variance }: SideTotals, category: LeagueCategory): number {
  if (category.makeup.kind !== "ratio" || !isPercentage(category)) {
    return variance[category.statId] ?? 0;
  }
  const { topStatId, bottomStatId } = category.makeup;
  const attempts = toCome[bottomStatId] ?? 0;
  const all = (now[bottomStatId] ?? 0) + attempts;
  return attempts === 0
    ? 0
    : makesVariance((toCome[topStatId] ?? 0) / attempts, attempts) / all ** 2;
}

const minus = (first: number | null, second: number | null) =>
  first === null || second === null ? null : first - second;

/** The difference as the screen prints it: whole counts, tenths of a percentage point, hundredths of a ratio. */
function printed(difference: number, category: LeagueCategory): number {
  const steps = isPercentage(category) ? 1000 : category.makeup.kind === "ratio" ? 100 : 1;
  return Math.round(difference * steps) / steps;
}

function resultOf(difference: number | null, { direction }: LeagueCategory): Result {
  if (difference === null) {
    return "unavailable";
  }
  if (difference === 0) {
    return "tie";
  }
  return difference > 0 === (direction === "higher") ? "win" : "loss";
}

function categoryDiff(
  mine: SideTotals,
  theirs: SideTotals,
  category: LeagueCategory
): CategoryDiff {
  const between = (totalsOf: (side: SideTotals) => StatTotals) =>
    minus(categoryTotal(totalsOf(mine), category), categoryTotal(totalsOf(theirs), category));
  const exact = between(({ now }) => now);
  // Every row is rounded as it prints, so the rows add up on the screen.
  const rounded = (value: number | null) => (value === null ? null : printed(value, category));
  const total = rounded(exact);
  const fromGames = rounded(between(({ expected }) => expected));
  const final = rounded(between(({ now, toCome }) => addTotals(now, toCome)));
  const spread = Math.sqrt(finalVariance(mine, category) + finalVariance(theirs, category));
  return {
    total,
    fromGames,
    fromPlay: minus(total, fromGames),
    toCome: minus(final, total),
    final,
    result: resultOf(exact, category),
    // An average gives fractions nobody can win by, so a pace that prints as level is a tie.
    finalResult: resultOf(final, category),
    decided: final !== null && final !== 0 && Math.abs(final) >= DECIDED_SPREADS * spread,
  };
}

/** Every category's difference between two teams' weeks, from the first one's side. */
export function weekDiff(
  mine: WeekSide,
  theirs: WeekSide,
  categories: readonly LeagueCategory[]
): WeekDiff {
  const [first, second] = [sideTotals(mine, categories), sideTotals(theirs, categories)];
  return Object.fromEntries(
    categories.map((category) => [category.statId, categoryDiff(first, second, category)])
  );
}
