/**
 * The categories a team punts, as agents name them: checked against the
 * league's own, so a misspelt punt is refused instead of ignored.
 */
import { z } from "zod";
import { ValidationError } from "../../shared/api/errors";
import type { LeagueCategory } from "../../shared/domain";

/** "none", or category names or stat ids. */
export const puntsSchema = z.union([
  z.literal("none"),
  z.array(z.string().trim().min(1).max(40)).min(1).max(40),
]);

/** The punted categories, each named by the league's own name or stat id; any other name is refused. */
export function puntedCategories(
  punts: "none" | readonly string[],
  categories: readonly LeagueCategory[]
): LeagueCategory[] {
  if (punts === "none") {
    return [];
  }
  const matches = (category: LeagueCategory, punt: string) =>
    category.statId === punt || category.displayName.toLowerCase() === punt.toLowerCase();
  const unknown = punts.filter((punt) => !categories.some((category) => matches(category, punt)));
  if (unknown.length > 0) {
    const known = categories.map(({ displayName, statId }) => `${displayName} (${statId})`);
    throw new ValidationError(
      `This league has no category ${unknown.join(", ")}. punts must be "none" or a list of ` +
        `this league's categories: ${known.join(", ")}`
    );
  }
  return categories.filter((category) => punts.some((punt) => matches(category, punt)));
}

/** Punted categories as results name them back. */
export function puntsOut(punted: readonly LeagueCategory[]) {
  return punted.map(({ statId, displayName }) => ({ statId, name: displayName }));
}
