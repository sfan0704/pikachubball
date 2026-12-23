/**
 * The per-game power ranking (FAN-171): all-play with every counting category
 * divided by games played, so the NBA schedule and streaming drop out. Ratio
 * categories are already per attempt and stay as they are.
 */
import { weeklyAllPlay, type AllPlayTable, type ScoringCategory } from "./all-play";
import { gamesPlayed } from "./daily-stats";
import type { LeagueCategory, WeekGames } from "./team-table";

/** What per-game all-play needs from a category: also whether it is a counting stat. */
export type PerGameCategory = ScoringCategory & Pick<LeagueCategory, "makeup">;

/** One team's week: its category values and its starting-slot games. */
export interface TeamGamesValues {
  readonly teamKey: string;
  readonly values: Readonly<Record<string, number | null | undefined>>;
  /** Null when Yahoo didn't say. */
  readonly games: WeekGames | null;
}

/**
 * A team's values with each counting category per game played. With 0 or
 * unknown games its counting values are unknown, never zero, so they win or
 * lose nothing; ratio categories keep their value.
 */
export function perGameValues(
  categories: readonly PerGameCategory[],
  team: TeamGamesValues
): TeamGamesValues {
  const played = team.games === null ? 0 : gamesPlayed(team.games).played;
  const values: Record<string, number | null | undefined> = { ...team.values };
  for (const category of categories) {
    if (category.makeup.kind === "counting") {
      const total = team.values[category.statId];
      values[category.statId] =
        played === 0 || total === undefined || total === null ? null : total / played;
    }
  }
  return { ...team, values };
}

/** One week's per-game all-play: every team against every other, counting stats per game. */
export function weeklyPerGameAllPlay(
  categories: readonly PerGameCategory[],
  teams: readonly TeamGamesValues[]
): AllPlayTable {
  return weeklyAllPlay(
    categories,
    teams.map((team) => perGameValues(categories, team))
  );
}
