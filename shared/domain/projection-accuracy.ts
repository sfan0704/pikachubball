/**
 * How accurate a projection source was over finished games (FAN-196): the
 * mean absolute error and bias of its per-game lines against what happened,
 * next to the same errors of two plain baselines over the same games. A game
 * the player sat out is never scored as zeros; it counts in a separate rate.
 */
import type { PeriodTotals } from "./daily-stats";
import type { Baselines } from "./projection-baselines";
import { MINUTES_STAT_ID } from "./recent-form";
import { appearance, statOf, type StatLine } from "./stat-value";
import type { LeagueCategory } from "./team-table";

/** Under this many scored player games the numbers move a lot from week to week. */
export const SMALL_SAMPLE_GAMES = 2000;

/** One projected line: minutes, the source's injury word, and stats by Yahoo stat id (makes and attempts apart). */
export interface ProjectedGameLine {
  readonly minutes: number;
  readonly injury: string | null;
  readonly stats: Readonly<Record<string, number>>;
}

/** What the source said about a player's game before it started. */
export type GamePrediction =
  | { readonly kind: "projected"; readonly line: ProjectedGameLine }
  | { readonly kind: "unprojected"; readonly reason: UnprojectedReason }
  | { readonly kind: "no-snapshot" };

/** Why a player had no projection to play: not in the file, not matched, or projected at 0 minutes. */
export type UnprojectedReason = "not-in-basketball-monster" | "unmatched" | "zero-minutes";

/** One finished game of a player, with the prediction and the baselines before it. */
export interface JudgedGame {
  readonly playerKey: string;
  /** US Eastern date. */
  readonly date: string;
  readonly prediction: GamePrediction;
  /** The player's line in the game, from Yahoo's game log. */
  readonly actual: StatLine;
  readonly baselines: Baselines;
}

/** One baseline's comparison: BBM's error over the games the baseline exists for, divided by the baseline's. */
export interface BaselineComparison {
  readonly games: number;
  readonly baselineMeanAbsoluteError: number;
  readonly projectionMeanAbsoluteError: number;
  /** Below 1 means the projection was closer; null when the baseline was never wrong. */
  readonly errorRatio: number | null;
}

/** The errors in one stat per player game. */
export interface StatAccuracy {
  readonly games: number;
  readonly meanAbsoluteError: number | null;
  /** Mean projected minus actual: above 0 means projected too high. */
  readonly bias: number | null;
  readonly versusSeasonAverage: BaselineComparison | null;
  readonly versusRecentAverage: BaselineComparison | null;
}

/** One league category's accuracy: a counting stat, a ratio's makes and attempts, or not projected. */
export type CategoryAccuracy =
  | { readonly kind: "counting"; readonly statId: string; readonly accuracy: StatAccuracy }
  | {
      readonly kind: "ratio";
      readonly statId: string;
      readonly numerator: StatAccuracy;
      readonly denominator: StatAccuracy;
      /** Summed projected makes over summed projected attempts, against the same of the actual lines. */
      readonly projectedRatio: number | null;
      readonly actualRatio: number | null;
    }
  | { readonly kind: "not-projected"; readonly statId: string };

/** How often a player projected to play sat out, by the source's injury word at the time. */
export interface SatOutRate {
  /** The injury word; null when the file had none. */
  readonly injury: string | null;
  readonly projectedGames: number;
  readonly didNotPlay: number;
  readonly rate: number;
}

/** A game played without a projection to play. */
export interface UnprojectedGame {
  readonly playerKey: string;
  readonly date: string;
  readonly reason: UnprojectedReason;
}

/** A game projected to play that the player sat out. */
export interface SatOutGame {
  readonly playerKey: string;
  readonly date: string;
  readonly injury: string | null;
}

/** The whole judgement over a set of games. */
export interface ProjectionAccuracy {
  /** Player games projected to play that were played: the games the errors cover. */
  readonly scoredGames: number;
  readonly smallSample: boolean;
  readonly minutes: StatAccuracy;
  readonly categories: readonly CategoryAccuracy[];
  readonly didNotPlay: {
    readonly games: number;
    readonly rate: number | null;
    readonly byInjury: readonly SatOutRate[];
    readonly list: readonly SatOutGame[];
  };
  readonly unprojected: readonly UnprojectedGame[];
  /** Dates with finished games but no saved file from before their tip-off. */
  readonly datesWithoutSnapshot: readonly string[];
}

/** A scored game reduced to what the error sums need. */
interface ScoredGame {
  readonly line: ProjectedGameLine;
  readonly actual: StatLine;
  readonly baselines: Baselines;
}

function measuredIn(line: StatLine, statId: string): number | null {
  const value = statOf(line, statId);
  return value.kind === "value" ? value.value : null;
}

function averageIn(period: PeriodTotals | null, statId: string): number | null {
  if (period === null || period.gamesPlayed === 0) {
    return null;
  }
  const total = measuredIn(period.line, statId);
  return total === null ? null : total / period.gamesPlayed;
}

/** Running sums of absolute and signed error. */
class ErrorSum {
  games = 0;
  absolute = 0;
  signed = 0;

  add(predicted: number, actual: number): void {
    this.games += 1;
    this.absolute += Math.abs(predicted - actual);
    this.signed += predicted - actual;
  }

  meanAbsolute(): number | null {
    return this.games === 0 ? null : this.absolute / this.games;
  }

  mean(): number | null {
    return this.games === 0 ? null : this.signed / this.games;
  }
}

function comparison(projection: ErrorSum, baseline: ErrorSum): BaselineComparison | null {
  const projectionError = projection.meanAbsolute();
  const baselineError = baseline.meanAbsolute();
  if (projectionError === null || baselineError === null) {
    return null;
  }
  return {
    games: baseline.games,
    baselineMeanAbsoluteError: baselineError,
    projectionMeanAbsoluteError: projectionError,
    errorRatio: baselineError === 0 ? null : projectionError / baselineError,
  };
}

/** One baseline's error sums and the projection's over the same games. */
function baselineSums(
  games: readonly ScoredGame[],
  statId: string,
  pick: (baselines: Baselines) => PeriodTotals | null
): { projection: ErrorSum; baseline: ErrorSum } {
  const projection = new ErrorSum();
  const baseline = new ErrorSum();
  for (const game of games) {
    const actual = measuredIn(game.actual, statId);
    const average = averageIn(pick(game.baselines), statId);
    const predicted = game.line.stats[statId];
    if (actual !== null && average !== null && predicted !== undefined) {
      projection.add(predicted, actual);
      baseline.add(average, actual);
    }
  }
  return { projection, baseline };
}

/** The projection's errors in one stat, and against each baseline. */
function statAccuracy(games: readonly ScoredGame[], statId: string): StatAccuracy {
  const errors = new ErrorSum();
  for (const game of games) {
    const actual = measuredIn(game.actual, statId);
    const predicted = game.line.stats[statId];
    if (actual !== null && predicted !== undefined) {
      errors.add(predicted, actual);
    }
  }
  const season = baselineSums(games, statId, (b) => b.seasonToDate);
  const recent = baselineSums(games, statId, (b) => b.recent);
  return {
    games: errors.games,
    meanAbsoluteError: errors.meanAbsolute(),
    bias: errors.mean(),
    versusSeasonAverage: comparison(season.projection, season.baseline),
    versusRecentAverage: comparison(recent.projection, recent.baseline),
  };
}

function summedRatio(
  games: readonly ScoredGame[],
  top: string,
  bottom: string,
  read: (game: ScoredGame, statId: string) => number | null
): number | null {
  let made = 0;
  let attempted = 0;
  for (const game of games) {
    const [t, b] = [read(game, top), read(game, bottom)];
    if (t === null || b === null) {
      return null;
    }
    made += t;
    attempted += b;
  }
  return attempted === 0 ? null : made / attempted;
}

function categoryAccuracy(
  games: readonly ScoredGame[],
  category: LeagueCategory,
  projects: (statId: string) => boolean
): CategoryAccuracy {
  const { statId, makeup } = category;
  if (makeup.kind === "counting" && projects(statId)) {
    return { kind: "counting", statId, accuracy: statAccuracy(games, statId) };
  }
  if (makeup.kind === "ratio" && projects(makeup.topStatId) && projects(makeup.bottomStatId)) {
    const { topStatId: top, bottomStatId: bottom } = makeup;
    return {
      kind: "ratio",
      statId,
      numerator: statAccuracy(games, top),
      denominator: statAccuracy(games, bottom),
      projectedRatio: summedRatio(games, top, bottom, (game, id) => game.line.stats[id] ?? null),
      actualRatio: summedRatio(games, top, bottom, (game, id) => measuredIn(game.actual, id)),
    };
  }
  return { kind: "not-projected", statId };
}

function satOutRates(projected: readonly { injury: string | null; sat: boolean }[]): SatOutRate[] {
  const byInjury = new Map<string | null, { projectedGames: number; didNotPlay: number }>();
  for (const { injury, sat } of projected) {
    const entry = byInjury.get(injury) ?? { projectedGames: 0, didNotPlay: 0 };
    entry.projectedGames += 1;
    entry.didNotPlay += sat ? 1 : 0;
    byInjury.set(injury, entry);
  }
  return [...byInjury.entries()]
    .map(([injury, counts]) => ({
      injury,
      ...counts,
      rate: counts.didNotPlay / counts.projectedGames,
    }))
    .sort((a, b) => b.projectedGames - a.projectedGames);
}

/**
 * Judges the games: a game projected to play (minutes over 0) and played is
 * scored in minutes and every league category the source projects; projected
 * but sat out counts toward the did-not-play rate, never as zeros; played
 * without a projection to play is listed as unprojected; a date with no file
 * from before tip-off is listed and left out. A game neither projected nor
 * played says nothing. Ratio categories are judged on makes and attempts,
 * never on averaged percentages.
 */
export function judgeProjections(
  games: readonly JudgedGame[],
  categories: readonly LeagueCategory[]
): ProjectionAccuracy {
  const scored: ScoredGame[] = [];
  const projectedToPlay: { injury: string | null; sat: boolean }[] = [];
  const satOut: SatOutGame[] = [];
  const unprojected: UnprojectedGame[] = [];
  const noSnapshot = new Set<string>();
  const projectedStats = new Set<string>();
  for (const game of games) {
    const played = appearance(game.actual) === "played";
    const sat = appearance(game.actual) === "didNotPlay";
    const { prediction, playerKey, date } = game;
    if (prediction.kind === "no-snapshot") {
      noSnapshot.add(date);
    } else if (prediction.kind === "unprojected") {
      if (played) {
        unprojected.push({ playerKey, date, reason: prediction.reason });
      }
    } else if (played || sat) {
      const { line } = prediction;
      projectedToPlay.push({ injury: line.injury, sat });
      Object.keys(line.stats).forEach((statId) => projectedStats.add(statId));
      if (played) {
        scored.push({ line, actual: game.actual, baselines: game.baselines });
      } else {
        satOut.push({ playerKey, date, injury: line.injury });
      }
    }
  }
  const projects = (statId: string) => projectedStats.has(statId);
  return {
    scoredGames: scored.length,
    smallSample: scored.length < SMALL_SAMPLE_GAMES,
    minutes: statAccuracy(scored, MINUTES_STAT_ID),
    categories: categories.map((category) => categoryAccuracy(scored, category, projects)),
    didNotPlay: {
      games: satOut.length,
      rate: projectedToPlay.length === 0 ? null : satOut.length / projectedToPlay.length,
      byInjury: satOutRates(projectedToPlay),
      list: satOut,
    },
    unprojected,
    datesWithoutSnapshot: [...noSnapshot].sort(),
  };
}
