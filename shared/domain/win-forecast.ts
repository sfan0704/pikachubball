/**
 * The chance to win each category of a head-to-head week, and how an added
 * player would change it (FAN-250). Both teams are projected to the end of the
 * week; the gap between them, over how far luck usually moves it, gives the
 * chance. Nothing here names whom to add: FAN-251 plans with these numbers.
 */
import { categoryParts, categoryTotal, type StatTotals } from "./categories";
import { gameLuck } from "./game-luck";
import { normalShare } from "./normal-curve";
import { perGameEffect, type ScoringPool } from "./pickup-ranking";
import { statPerGame } from "./recent-form";
import type { LeagueCategory } from "./team-table";
import {
  projectedFinal,
  teamAhead,
  type ExpectedGames,
  type LineupDays,
  type ProjectionGap,
  type TeamSnapshot,
} from "./week-projection";

/** Both teams, the league and the user's punts, frozen at one moment. */
export interface WeekSnapshot extends LineupDays {
  readonly mine: TeamSnapshot;
  readonly theirs: TeamSnapshot;
  /** The league's categories and how far rostered players differ in each. */
  readonly pool: ScoringPool;
  /** Stat ids of the categories the user gives up. They weigh nothing and never change a final or a chance. */
  readonly punts: ReadonlySet<string>;
}

/** Why a category has no forecast: the app can't build it, a stat is unknown, or a ratio has nothing on its bottom. */
export type ForecastGap = ProjectionGap | "category-not-built" | "stat-unknown" | "no-attempts";

/** One category at the end of the week, or why it can't be told. */
export type CategoryForecast =
  | {
      readonly kind: "forecast";
      /** Each team's projected final. */
      readonly mine: number;
      readonly theirs: number;
      /** How far the user's team is ahead, turned so that more is better. */
      readonly gap: number;
      /** How far luck usually moves the gap: one standard deviation. */
      readonly swing: number;
      /** The share of the category the user can expect to win, a tie counting as half. */
      readonly chance: number;
      /** What one spread of extra production is worth here. 0 for a punt; null when rostered players give no spread. */
      readonly weight: number | null;
      /** Whether nothing is left to play on either team, so the result is certain. */
      readonly settled: boolean;
    }
  | { readonly kind: "unavailable"; readonly reason: ForecastGap };

/** Every category's forecast, with what it takes to work out a hypothetical addition. */
export interface WeekForecast {
  readonly pool: ScoringPool;
  readonly punts: ReadonlySet<string>;
  readonly mine: StatTotals;
  readonly categories: Readonly<Record<string, CategoryForecast>>;
  /** Players on either team with games left but no game this season, who add nothing. */
  readonly withoutAverage: readonly string[];
  /** Each team's games not yet begun that get into the lineup; null without a projection. */
  readonly gamesLeft: { readonly mine: number; readonly theirs: number } | null;
}

/** Finals closer than this are a tie; anything smaller is float noise. */
const SAME = 1e-9;

/** The chance to win from the gap and the swing; with no swing the finals decide, a tie being half a win. */
export function winChance(gap: number, swing: number): number {
  if (swing > 0) {
    return normalShare(gap / swing);
  }
  if (Math.abs(gap) <= SAME) {
    return 0.5;
  }
  return gap > 0 ? 1 : 0;
}

/**
 * What one spread of extra production is worth in a category: how fast the
 * chance rises (1 when level, falling as the gap passes the swing) times the
 * spread over the swing. Nothing when the result is certain.
 */
export function categoryWeight(gap: number, swing: number, spread: number): number {
  return swing > 0 ? (Math.exp(-0.5 * (gap / swing) ** 2) * spread) / swing : 0;
}

/** The stat a ratio divides by, such as attempts; null for a counting category. */
function bottomStat({ makeup }: LeagueCategory): string | null {
  return makeup.kind === "ratio" ? makeup.bottomStatId : null;
}

/** A ratio's projected bottom, such as attempts; 1 for a counting category, whose total isn't divided. */
function bottomOf(totals: StatTotals, category: LeagueCategory): number | null {
  const statId = bottomStat(category);
  return statId === null ? 1 : (totals[statId] ?? null);
}

/** One player's part of the variance of the team's total in a category; null when a stat is unknown. */
function playerVariance(
  { season, expected, variance }: ExpectedGames,
  category: LeagueCategory,
  teamRate: number | null
): number | null {
  const average = statPerGame(season, bottomStat(category) ?? category.statId);
  // What the player adds in a game: the count, or the makes above the team's rate.
  const perGame = perGameEffect(season, category, teamRate);
  if (average === null || perGame === null) {
    return null;
  }
  const luck = gameLuck(category, average);
  const fromGames = expected * luck;
  const fromAverage = ((expected ** 2 + variance) * luck) / season.gamesPlayed;
  const fromMissedGames = variance * perGame ** 2;
  return fromGames + fromAverage + fromMissedGames;
}

/** The variance of a team's projected final in a category; null when a stat is unknown. */
export function finalVariance(
  final: StatTotals,
  games: readonly ExpectedGames[],
  category: LeagueCategory
): number | null {
  const bottom = bottomOf(final, category);
  const rate = categoryTotal(final, category);
  let sum = 0;
  for (const ahead of games) {
    const own = playerVariance(ahead, category, rate);
    if (own === null) {
      return null;
    }
    sum += own;
  }
  return bottom === null ? null : sum / bottom ** 2;
}

/** Why a category has no value from these totals; null when it has one. */
function gapIn(totals: StatTotals, category: LeagueCategory): ForecastGap | null {
  const parts = categoryParts(category);
  if (parts.length === 0) {
    return "category-not-built";
  }
  if (parts.some((statId) => (totals[statId] ?? null) === null)) {
    return "stat-unknown";
  }
  return categoryTotal(totals, category) === null ? "no-attempts" : null;
}

/** No forecast for a category, and why; without a better reason, a stat is unknown. */
function unavailable(reason: ForecastGap | null): CategoryForecast {
  return { kind: "unavailable", reason: reason ?? "stat-unknown" };
}

/** A difference turned so that more is better. */
export function oriented(difference: number, { direction }: LeagueCategory): number {
  return direction === "higher" ? difference : -difference;
}

/** A category's forecast from the user's totals, their final and the swing. */
export function forecastOf(
  { pool, punts }: Pick<WeekForecast, "pool" | "punts">,
  category: LeagueCategory,
  totals: StatTotals,
  { theirs, swing }: { readonly theirs: number; readonly swing: number }
): CategoryForecast {
  const reason = gapIn(totals, category);
  const mine = categoryTotal(totals, category);
  const bottom = bottomOf(totals, category);
  if (reason !== null || mine === null || bottom === null) {
    return unavailable(reason);
  }
  const gap = oriented(mine - theirs, category);
  const spread = pool.scales[category.statId]?.spread ?? null;
  // A percentage's spread is in makes, so it moves the percentage by its share of the attempts.
  const weight = spread === null ? null : categoryWeight(gap, swing, spread / bottom);
  return {
    kind: "forecast",
    mine,
    theirs,
    gap,
    swing,
    chance: winChance(gap, swing),
    weight: punts.has(category.statId) ? 0 : weight,
    settled: swing === 0,
  };
}

/** One team's finish: its projected final and the games that lead to it. */
export interface TeamFinish {
  readonly final: StatTotals;
  readonly games: readonly ExpectedGames[];
}

/** Every category's forecast from both teams' projected finals. */
export function forecastFromFinishes(
  rules: Pick<WeekForecast, "pool" | "punts">,
  mine: TeamFinish,
  theirs: TeamFinish
): WeekForecast["categories"] {
  return Object.fromEntries(
    rules.pool.categories.map((category): [string, CategoryForecast] => {
      const reason = gapIn(theirs.final, category) ?? gapIn(mine.final, category);
      const value = categoryTotal(theirs.final, category);
      const [first, second] = [mine, theirs].map(({ final, games }) =>
        finalVariance(final, games, category)
      );
      if (reason !== null || value === null || first === null || second === null) {
        return [category.statId, unavailable(reason)];
      }
      const swing = Math.sqrt(first + second);
      return [category.statId, forecastOf(rules, category, mine.final, { theirs: value, swing })];
    })
  );
}

/** A week where no category can be told, all for the same reason. */
function withoutForecast({ pool, punts }: WeekSnapshot, reason: ProjectionGap): WeekForecast {
  const categories = Object.fromEntries(
    pool.categories.map(({ statId }) => [statId, { kind: "unavailable", reason } as const])
  );
  return { pool, punts, mine: {}, categories, withoutAverage: [], gamesLeft: null };
}

/**
 * Every category's projected finals, chance and weight. Made from scratch each
 * time, so a player Yahoo no longer lists as out counts again with the next read.
 */
export function forecastWeek(snapshot: WeekSnapshot): WeekForecast {
  const { pool, punts } = snapshot;
  const mine = teamAhead(snapshot, snapshot.mine, pool);
  const theirs = teamAhead(snapshot, snapshot.theirs, pool);
  if (mine.kind === "unknown") {
    return withoutForecast(snapshot, mine.reason);
  }
  if (theirs.kind === "unknown") {
    return withoutForecast(snapshot, theirs.reason);
  }
  const finish = ({ counted }: TeamSnapshot, games: readonly ExpectedGames[]): TeamFinish => ({
    final: projectedFinal(counted, games, pool.categories),
    games,
  });
  const [me, them] = [finish(snapshot.mine, mine.games), finish(snapshot.theirs, theirs.games)];
  return {
    pool,
    punts,
    mine: me.final,
    categories: forecastFromFinishes({ pool, punts }, me, them),
    withoutAverage: [...mine.withoutAverage, ...theirs.withoutAverage],
    gamesLeft: { mine: mine.gamesLeft, theirs: theirs.gamesLeft },
  };
}
