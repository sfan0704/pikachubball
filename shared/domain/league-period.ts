/**
 * A league table's period as the League maths reads it: official records,
 * and all-play and luck with skipped weeks left out. The League screen and
 * the agent connector's standings both build on these.
 */
import { officialWeekRecords, type TeamCategoryValues } from "./all-play";
import { countedSeason, countedWeek, isWeekInProgress } from "./skipped-weeks";
import type { CountedPeriod, LeagueWeek } from "./skipped-weeks";
import type { TeamRecord, TeamTable } from "./team-table";

/** Each team's values in the league's own categories, as the League maths takes them. */
export function teamValues(table: TeamTable): TeamCategoryValues[] {
  return table.teams.map((team) => ({ teamKey: team.teamKey, values: team.categoryValues }));
}

/**
 * Each team's official category record for the table's period: Yahoo's
 * standings for the season, or the week's results against the real opponent.
 * Teams without one (no standings, a bye) are left out.
 */
export function officialRecords(table: TeamTable): Readonly<Record<string, TeamRecord>> {
  if (table.scope.kind === "week") {
    return officialWeekRecords(table.settings.categories, teamValues(table), table.pairings);
  }
  return Object.fromEntries(
    table.teams.flatMap((team) => (team.record === null ? [] : [[team.teamKey, team.record]]))
  );
}

/** A week's table as the luck maths reads it. */
function leagueWeek(table: TeamTable): LeagueWeek {
  if (table.scope.kind !== "week") {
    throw new Error("A league week needs a week table");
  }
  return {
    week: table.scope.week,
    inProgress: isWeekInProgress(table),
    categories: table.settings.categories,
    teams: table.teams.map((team) => ({
      teamKey: team.teamKey,
      values: team.categoryValues,
      games: team.games,
    })),
    pairings: table.pairings,
  };
}

/** One week's all-play and luck records from that week's table, skipped teams left out. */
export function weekPeriod(table: TeamTable): CountedPeriod {
  return countedWeek(leagueWeek(table));
}

/**
 * The season's all-play and luck records: every week's table played out
 * without its skipped teams, then added up (method A), against Yahoo's
 * season record less the finished weeks each team was skipped in.
 */
export function seasonPeriod(season: TeamTable, weeks: readonly TeamTable[]): CountedPeriod {
  return countedSeason(weeks.map(leagueWeek), officialRecords(season));
}
