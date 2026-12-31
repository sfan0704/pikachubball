/**
 * The categories a team punts: as an agent names them, checked against the
 * league's own so a misspelt punt is refused instead of ignored, or as the user
 * saved them in Pikachu (FAN-241).
 */
import { z } from "zod";
import { ValidationError } from "../../shared/api/errors";
import type { LeagueCategory } from "../../shared/domain";
import type { PuntsChoice } from "./daily-report";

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

/** The user's punts for one answer, and what they saved. */
export interface UserPunts extends PuntsChoice {
  readonly source: "saved" | "request";
  /** What the user saved in Pikachu; empty when they chose none, null when they never chose. */
  readonly saved: readonly LeagueCategory[] | null;
}

/**
 * The user's punts: what the agent sent, or else what the user saved, given as
 * stat ids. Null when there is neither, which is never "none". A saved category
 * the league no longer has is left out, as on the Analytics screen.
 */
export function userPunts(
  asked: z.infer<typeof puntsSchema> | undefined,
  savedStatIds: readonly string[] | null,
  categories: readonly LeagueCategory[]
): UserPunts | null {
  const saved = savedStatIds && categories.filter(({ statId }) => savedStatIds.includes(statId));
  if (asked !== undefined) {
    return { punted: puntedCategories(asked, categories), source: "request", saved };
  }
  return saved && { punted: saved, source: "saved", saved };
}

/** Punted categories as results name them back. */
export function puntsOut(punted: readonly LeagueCategory[]) {
  return punted.map(({ statId, displayName }) => ({ statId, name: displayName }));
}
