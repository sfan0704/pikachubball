/**
 * Adding projections to what a team has already counted. Projections come as
 * stat lines like Yahoo's, so ratio categories are built from summed makes and
 * attempts exactly as counted ones are, never from averaged percentages.
 */
import { partsOfAll, type StatTotals } from "./categories";
import { statOf, type StatLine } from "./stat-value";
import type { LeagueCategory } from "./team-table";

/**
 * Projected lines summed for every stat the categories are built from. A stat
 * that any line doesn't project is unknown (null). No lines at all is 0 for
 * every stat: nothing is left to add, which is a real zero.
 */
export function projectedTotals(
  lines: readonly StatLine[],
  categories: readonly LeagueCategory[]
): StatTotals {
  return Object.fromEntries(
    partsOfAll(categories).map((statId) => [
      statId,
      lines.reduce<number | null>((sum, line) => {
        const value = statOf(line, statId);
        return sum === null || value.kind !== "value" ? null : sum + value.value;
      }, 0),
    ])
  );
}

/** Two sets of totals added stat by stat; a stat unknown on either side is unknown. */
export function addTotals(first: StatTotals, second: StatTotals): StatTotals {
  const statIds = new Set([...Object.keys(first), ...Object.keys(second)]);
  return Object.fromEntries(
    [...statIds].map((statId) => {
      const a = first[statId] ?? null;
      const b = second[statId] ?? null;
      return [statId, a === null || b === null ? null : a + b];
    })
  );
}
