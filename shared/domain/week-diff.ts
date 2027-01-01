/**
 * Why a team is ahead or behind this week, and where the week is heading
 * (FAN-229). The difference so far splits into what the games played would
 * bring at everyone's average, and how players did against it. The end of the
 * week is the forecast's (FAN-250), so it agrees with the chances to win.
 */
import { categoryTotal, isPercentage, partsOfAll, type StatTotals } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import { sumKnown } from "./projected-totals";
import { statPerGame } from "./recent-form";
import { appearance, statOf, type StatLine } from "./stat-value";
import type { LeagueCategory } from "./team-table";
import type { CategoryForecast, WeekForecast } from "./win-forecast";

/** A final gap of this many swings rarely turns. */
const DECIDED_SWINGS = 1.5;

/** One game a player started for the team this week. */
export interface CountedGame {
  readonly line: StatLine;
  /** The player's average; null when there is none, and the game then counts as an average one. */
  readonly baseline: PeriodTotals | null;
  /** A game still being played is judged only once it is over. */
  readonly live: boolean;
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
  /** Whether luck rarely turns the final difference, without adding players. */
  readonly decided: boolean;
}

/** Every category's differences by stat id. */
export type WeekDiff = Readonly<Record<string, CategoryDiff>>;

/** A team's totals by stat id: so far, and at average for the same games. */
interface SideTotals {
  readonly now: StatTotals;
  readonly expected: StatTotals;
}

function countOf(line: StatLine, statId: string): number | null {
  const value = statOf(line, statId);
  return value.kind === "value" ? value.value : null;
}

function averageOf(baseline: PeriodTotals | null, statId: string): number | null {
  return baseline === null ? null : statPerGame(baseline, statId);
}

function sideTotals(
  counted: readonly CountedGame[],
  categories: readonly LeagueCategory[]
): SideTotals {
  const played = counted.filter(({ line }) => appearance(line) !== "didNotPlay");
  const byStat = (valueOf: (statId: string) => number | null): StatTotals =>
    Object.fromEntries(partsOfAll(categories).map((statId) => [statId, valueOf(statId)]));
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
  };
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
  category: LeagueCategory,
  forecast: CategoryForecast
): CategoryDiff {
  const between = (totalsOf: (side: SideTotals) => StatTotals) =>
    minus(categoryTotal(totalsOf(mine), category), categoryTotal(totalsOf(theirs), category));
  const exact = between(({ now }) => now);
  // Every row is rounded as it prints, so the rows add up on the screen.
  const rounded = (value: number | null) => (value === null ? null : printed(value, category));
  const total = rounded(exact);
  const fromGames = rounded(between(({ expected }) => expected));
  const final = forecast.kind === "forecast" ? rounded(forecast.mine - forecast.theirs) : null;
  return {
    total,
    fromGames,
    fromPlay: minus(total, fromGames),
    toCome: minus(final, total),
    final,
    result: resultOf(exact, category),
    // An average gives fractions nobody can win by, so a final that prints as level is a tie.
    finalResult: resultOf(final, category),
    decided:
      forecast.kind === "forecast" &&
      final !== 0 &&
      Math.abs(forecast.gap) >= DECIDED_SWINGS * forecast.swing,
  };
}

/** Every category's difference between two teams' weeks, from the first one's side. */
export function weekDiff(
  mine: readonly CountedGame[],
  theirs: readonly CountedGame[],
  { pool: { categories }, categories: forecasts }: Pick<WeekForecast, "pool" | "categories">
): WeekDiff {
  const [first, second] = [sideTotals(mine, categories), sideTotals(theirs, categories)];
  return Object.fromEntries(
    categories.map((category) => [
      category.statId,
      categoryDiff(first, second, category, forecasts[category.statId]),
    ])
  );
}
