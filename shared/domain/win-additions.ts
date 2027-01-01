/**
 * What adding players would do to a week's forecast (FAN-250). An addition is
 * a set of stat totals on top of the user's team; the forecast passed in never
 * changes and its swing is kept, so additions can be tried in any order.
 */
import { categoryTotal, partsOfAll, type StatTotals } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import { perGameEffect, type CategoryScores } from "./pickup-ranking";
import { addTotals } from "./projected-totals";
import { statPerGame } from "./recent-form";
import type { LeagueCategory } from "./team-table";
import { forecastOf, oriented, winChance, type WeekForecast } from "./win-forecast";

/** The share of games an added player is expected to play. Applied here and nowhere else. */
const ADDED_PLAY_RATE = 0.9;

/** What an added player is expected to bring over this many games; a stat they have no average in is unknown. */
export function addedTotals(
  categories: readonly LeagueCategory[],
  season: PeriodTotals,
  games: number
): StatTotals {
  return Object.fromEntries(
    partsOfAll(categories).map((statId) => {
      const average = statPerGame(season, statId);
      return [statId, average === null ? null : average * games * ADDED_PLAY_RATE];
    })
  );
}

/**
 * The category wins an addition brings: the change in chance summed over the
 * categories that aren't punted. A category without a forecast stays out.
 * Null when the addition lacks a stat that counts.
 */
export function winsAdded(forecast: WeekForecast, added: StatTotals): number | null {
  const totals = addTotals(forecast.mine, added);
  let wins = 0;
  for (const category of forecast.pool.categories) {
    const before = forecast.categories[category.statId];
    if (before.kind === "forecast" && !forecast.punts.has(category.statId)) {
      const mine = categoryTotal(totals, category);
      if (mine === null) {
        return null;
      }
      const gap = oriented(mine - before.theirs, category);
      wins += winChance(gap, before.swing) - before.chance;
    }
  }
  return wins;
}

/** The forecast with an addition on the user's team: finals, chances and weights move, the swing doesn't. */
export function forecastWith(forecast: WeekForecast, added: StatTotals): WeekForecast {
  const mine = addTotals(forecast.mine, added);
  const categories = Object.fromEntries(
    forecast.pool.categories.map((category) => {
      const before = forecast.categories[category.statId];
      return [
        category.statId,
        before.kind === "forecast" ? forecastOf(forecast, category, mine, before) : before,
      ];
    })
  );
  return { ...forecast, mine, categories };
}

/**
 * What one game from a player adds in each category, in rostered players'
 * spreads and measured from an empty slot. A percentage is the makes above the
 * team's own projected rate. Null where it can't be known.
 */
export function gameStrengths(forecast: WeekForecast, season: PeriodTotals): CategoryScores {
  return Object.fromEntries(
    forecast.pool.categories.map((category) => {
      const scale = forecast.pool.scales[category.statId];
      const isForecast = forecast.categories[category.statId].kind === "forecast";
      const rate = categoryTotal(forecast.mine, category);
      const effect = scale === null || !isForecast ? null : perGameEffect(season, category, rate);
      return [category.statId, scale === null || effect === null ? null : effect / scale.spread];
    })
  );
}

/**
 * One number for a game from a player this week: their strengths averaged by
 * the categories' weights. It chooses who covers a night; `winsAdded` scores
 * the result. Null when a weighted category's strength is unknown or no
 * category weighs anything.
 */
export function gameValue(forecast: WeekForecast, season: PeriodTotals): number | null {
  const strengths = gameStrengths(forecast, season);
  let [sum, weights] = [0, 0];
  for (const [statId, category] of Object.entries(forecast.categories)) {
    const weight = category.kind === "forecast" ? (category.weight ?? 0) : 0;
    if (weight > 0) {
      const strength = strengths[statId];
      if (strength === null) {
        return null;
      }
      sum += weight * strength;
      weights += weight;
    }
  }
  return weights === 0 ? null : sum / weights;
}
