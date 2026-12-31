/**
 * The daily report's "category in play" rule (FAN-220): whether either team
 * can still take a category at its per-game averages and games left. That is a
 * pace from averages, not a projection.
 */
import {
  categoryParts,
  categoryTotal,
  isPercentage,
  partsOfAll,
  type StatTotals,
} from "./categories";
import type { PeriodTotals } from "./daily-stats";
import { addTotals, sumKnown } from "./projected-totals";
import { statPerGame } from "./recent-form";
import { checked, known, type Check, type Condition } from "./report-check";
import { REPORT_CUTOFFS } from "./report-cutoffs";
import type { LeagueCategory } from "./team-table";
import { compareCategories } from "./views";

/** One team's side of the week. */
export interface TeamPace {
  /** What has counted this week, by stat id. */
  readonly counted: StatTotals;
  /** What the team averages per starting-slot game, by stat id. */
  readonly perGame: StatTotals;
  /** Starting-slot games left this week; null when unknown. */
  readonly gamesLeft: number | null;
}

/** One team's numbers behind the check. */
export interface TeamPaceNumbers {
  readonly now: number | null;
  /** Where the team finishes at its per-game averages. */
  readonly atPace: number | null;
  readonly gamesLeft: number | null;
}

/** The numbers behind the category-in-play check. */
export interface CategoryInPlayNumbers {
  readonly mine: TeamPaceNumbers;
  readonly theirs: TeamPaceNumbers;
}

/** A starter's season so far, and how many games they still have this week. */
export interface StarterPace {
  readonly season: PeriodTotals;
  readonly gamesLeft: number;
}

/** One stat over the given games at each player's season average; null when an average is unknown. */
export function statOverGames(
  players: readonly { readonly season: PeriodTotals | null; readonly games: number }[],
  statId: string
): number | null {
  return sumKnown(
    players.map(({ season, games }) => {
      const average = season === null ? null : statPerGame(season, statId);
      return average === null ? null : average * games;
    })
  );
}

/**
 * What a team averages per starting-slot game still to come: its starters'
 * season averages, each counted once per game that starter has left. A starter
 * who hasn't played this season has no average and is left out; a stat that
 * another starter's totals lack is unknown.
 */
export function teamPerGame(
  starters: readonly StarterPace[],
  categories: readonly LeagueCategory[]
): StatTotals {
  const playing = starters.filter(
    ({ season, gamesLeft }) => season.gamesPlayed > 0 && gamesLeft > 0
  );
  const games = playing.reduce((sum, { gamesLeft }) => sum + gamesLeft, 0);
  return Object.fromEntries(
    partsOfAll(categories).map((statId) => {
      const total = statOverGames(
        playing.map(({ season, gamesLeft }) => ({ season, games: gamesLeft })),
        statId
      );
      return [statId, total === null || games === 0 ? null : total / games];
    })
  );
}

/** The team's totals of the category's stats once its games left are added at its averages. */
function totalsAtPace({ counted, perGame, gamesLeft }: TeamPace, parts: readonly string[]) {
  const now: StatTotals = Object.fromEntries(parts.map((id) => [id, counted[id] ?? null]));
  if (gamesLeft === 0) {
    return { now, atPace: now };
  }
  const toCome: StatTotals = Object.fromEntries(
    parts.map((id) => {
      const average = perGame[id] ?? null;
      return [id, average === null || gamesLeft === null ? null : average * gamesLeft];
    })
  );
  return { now, atPace: addTotals(now, toCome) };
}

/** Where the team finishes in the stats behind one category at its per-game averages; null where unknown. */
export function finishAtPace(pace: TeamPace, category: LeagueCategory): StatTotals {
  return totalsAtPace(pace, categoryParts(category)).atPace;
}

const allMeasured = (totals: StatTotals) => Object.values(totals).every((value) => value !== null);

/**
 * Whether the category's result can still change, with each team finishing
 * between where it stands and where its pace takes it. A ratio with no
 * attempts yet has no result, which is different from a stat nobody knows.
 */
function canStillChange(
  category: LeagueCategory,
  mine: readonly (number | null)[],
  theirs: readonly (number | null)[]
): boolean {
  const results = mine.flatMap((mineEnd) =>
    theirs.map(
      (theirEnd) =>
        compareCategories(
          [category],
          { [category.statId]: mineEnd },
          { [category.statId]: theirEnd }
        ).categories[0].result
    )
  );
  return new Set(results).size > 1;
}

/**
 * Whether a percentage is still close at pace with games left. Percentages
 * swing both ways, so a gap this small often turns even when neither pace
 * alone would turn it (FAN-219).
 */
function isClosePercentage(
  category: LeagueCategory,
  mine: TeamPaceNumbers,
  theirs: TeamPaceNumbers
): boolean {
  const gamesLeft = (mine.gamesLeft ?? 0) + (theirs.gamesLeft ?? 0) > 0;
  // The tolerance keeps float noise from deciding a gap exactly at the cut-off.
  const close = known(
    mine.atPace,
    theirs.atPace,
    (a, b) => Math.abs(a - b) <= REPORT_CUTOFFS.inPlayPercentageGap + 1e-9
  );
  return isPercentage(category) && gamesLeft && close === true;
}

/**
 * Category in play: the result can still change this week. "No" means it is
 * settled at these averages: the trailing team's pace doesn't reach what the
 * other has now (and a percentage isn't close), or no games are left.
 */
export function categoryInPlayCheck(
  category: LeagueCategory,
  mine: TeamPace,
  theirs: TeamPace
): Check<CategoryInPlayNumbers> {
  const parts = categoryParts(category);
  const sides = [mine, theirs].map((team) => {
    const totals = totalsAtPace(team, parts);
    return {
      measured: parts.length > 0 && allMeasured(totals.now) && allMeasured(totals.atPace),
      numbers: {
        now: categoryTotal(totals.now, category),
        atPace: categoryTotal(totals.atPace, category),
        gamesLeft: team.gamesLeft,
      },
    };
  });
  const [me, them] = sides;
  const condition: Condition = sides.every((side) => side.measured)
    ? canStillChange(
        category,
        [me.numbers.now, me.numbers.atPace],
        [them.numbers.now, them.numbers.atPace]
      ) || isClosePercentage(category, me.numbers, them.numbers)
    : null;
  return checked(condition, { mine: me.numbers, theirs: them.numbers });
}
