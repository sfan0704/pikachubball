import type { LeagueCategory } from "@shared/domain";

/** The listed punts in the league's own order, without a category the league no longer has. */
export function puntedCategories(
  punts: readonly string[],
  categories: readonly LeagueCategory[]
): LeagueCategory[] {
  return categories.filter(({ statId }) => punts.includes(statId));
}
