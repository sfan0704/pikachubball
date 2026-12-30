/**
 * How the accuracy view of `get_projection_history` writes its judgement for an agent: rounded
 * numbers, categories keyed by stat id, and player names next to keys.
 */
import type {
  BaselineComparison,
  CategoryAccuracy,
  ProjectionAccuracy,
  StatAccuracy,
} from "../../shared/domain";

/** The most sat-out and unprojected games listed one by one; the counts cover them all. */
export const MAX_LISTED_GAMES = 50;

function rounded(value: number | null): number | null {
  return value === null ? null : Math.round(value * 1000) / 1000;
}

function comparisonOut(comparison: BaselineComparison | null) {
  if (comparison === null) {
    return null;
  }
  return {
    games: comparison.games,
    baselineMeanAbsoluteError: rounded(comparison.baselineMeanAbsoluteError),
    projectionMeanAbsoluteError: rounded(comparison.projectionMeanAbsoluteError),
    errorRatio: rounded(comparison.errorRatio),
  };
}

function statOut(accuracy: StatAccuracy) {
  return {
    games: accuracy.games,
    meanAbsoluteError: rounded(accuracy.meanAbsoluteError),
    bias: rounded(accuracy.bias),
    versusSeasonAverage: comparisonOut(accuracy.versusSeasonAverage),
    versusLast10Average: comparisonOut(accuracy.versusRecentAverage),
  };
}

function categoryOut(category: CategoryAccuracy) {
  switch (category.kind) {
    case "counting":
      return statOut(category.accuracy);
    case "ratio":
      return {
        numerator: statOut(category.numerator),
        denominator: statOut(category.denominator),
        projectedRatio: rounded(category.projectedRatio),
        actualRatio: rounded(category.actualRatio),
      };
    case "not-projected":
      return { value: null, reason: "category-not-projected" };
  }
}

/** The judgement as the tool returns it; `nameOf` gives each player's Yahoo name. */
export function accuracyOut(accuracy: ProjectionAccuracy, nameOf: (playerKey: string) => string) {
  const { didNotPlay, unprojected } = accuracy;
  return {
    scoredGames: accuracy.scoredGames,
    smallSample: accuracy.smallSample,
    minutes: statOut(accuracy.minutes),
    byCategory: Object.fromEntries(
      accuracy.categories.map((category) => [category.statId, categoryOut(category)])
    ),
    didNotPlay: {
      games: didNotPlay.games,
      rate: rounded(didNotPlay.rate),
      byInjury: didNotPlay.byInjury.map((entry) => ({ ...entry, rate: rounded(entry.rate) })),
      listed: didNotPlay.list
        .slice(0, MAX_LISTED_GAMES)
        .map((game) => ({ ...game, name: nameOf(game.playerKey) })),
    },
    unprojected: {
      games: unprojected.length,
      listed: unprojected
        .slice(0, MAX_LISTED_GAMES)
        .map((game) => ({ ...game, name: nameOf(game.playerKey) })),
    },
    datesWithoutSnapshot: accuracy.datesWithoutSnapshot,
  };
}
