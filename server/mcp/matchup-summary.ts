/**
 * A week's head-to-head for tools: which table to read, who the team plays,
 * both sides' totals and games, and who leads each category.
 */
import type { LeagueScope } from "../../shared/api/league-scope";
import { NotFoundError, ValidationError } from "../../shared/api/errors";
import {
  compareCategories,
  gamesPlayed,
  isSeasonWeek,
  opponentOf,
  pairingFor,
  weekOutcome,
  weekStatus,
  type LeagueCategory,
  type TeamRow,
  type TeamTable,
} from "../../shared/domain";
import { getLeagueScope } from "../services/league-scope-service";
import type { ToolContext } from "./agent-tool";
import { categoryValues, knownValue } from "./tool-values";

/** A team's side of the matchup: its week totals from Yahoo and its games played and left. */
function teamSide(team: TeamRow, categories: readonly LeagueCategory[]) {
  return {
    teamKey: team.teamKey,
    teamName: team.teamName,
    weekTotals: categoryValues(team.categoryValues, categories),
    games:
      team.games === null
        ? null
        : { played: gamesPlayed(team.games).played, left: team.games.remaining },
  };
}

/** Each category's week totals and who leads it, from the user's side. */
function weekScore(table: TeamTable, mine: TeamRow, theirs: TeamRow) {
  const comparison = compareCategories(
    table.settings.categories,
    mine.categoryValues,
    theirs.categoryValues
  );
  const pairing = pairingFor(table, mine.teamKey);
  const started =
    table.scope.kind === "week" && weekStatus(table.settings, table.scope.week) !== "not-started";
  return {
    result: pairing && started ? weekOutcome(pairing, mine.teamKey) : null,
    score: comparison.score,
    byCategory: Object.fromEntries(
      comparison.categories.map((entry) => [
        entry.category.statId,
        {
          leader: leaderOf(entry.result),
          mine: knownValue(entry.mine),
          theirs: knownValue(entry.theirs),
        },
      ])
    ),
  };
}

/** Who leads a category, in the words tool results use. */
export function leaderOf(result: "win" | "loss" | "tie" | "unavailable") {
  const LEADERS = { win: "mine", loss: "theirs", tie: "tied", unavailable: "unknown" } as const;
  return LEADERS[result];
}

/** A team with no matchup that week (a bye, or a playoff week not yet set): its name only. */
function unpairedSide(team: TeamRow, categories: readonly LeagueCategory[]) {
  return {
    teamKey: team.teamKey,
    teamName: team.teamName,
    weekTotals: categoryValues({}, categories),
    games: null,
  };
}

/**
 * This week's table, and the asked week's when it is another one. The current
 * week is read first so a week outside the season is refused before Yahoo is
 * asked for it (Yahoo fails such a week instead of saying it has none).
 */
export async function weekTables(
  { storage, leagues }: ToolContext,
  leagueKey: string,
  week: number | undefined
): Promise<{ current: TeamTable; table: TeamTable }> {
  const read = (scope: LeagueScope) => getLeagueScope(storage, leagues, leagueKey, scope);
  const current = await read("current");
  if (week === undefined || week === current.settings.currentWeek) {
    return { current, table: current };
  }
  if (!isSeasonWeek(current.settings, week)) {
    const { startWeek, endWeek } = current.settings;
    throw new ValidationError(
      `week must be a scoring week of this league: ${startWeek} to ${endWeek}`
    );
  }
  return { current, table: await read(week) };
}

/** The team and its opponent in that week's table. */
export function teamsIn(table: TeamTable, current: TeamTable, teamKey: string) {
  const mine = table.teams.find((team) => team.teamKey === teamKey);
  // In a week with no pairing for the team, Yahoo's table leaves it out: name it from this week's.
  const named = mine ?? current.teams.find((team) => team.teamKey === teamKey);
  if (named === undefined) {
    throw new NotFoundError("That team");
  }
  const opponentKey = opponentOf(table, teamKey);
  return { mine, named, theirs: table.teams.find((team) => team.teamKey === opponentKey) };
}

/** Both sides of the week and its score; no opponent or score when the team has no pairing. */
export function headToHead(
  table: TeamTable,
  { mine, named, theirs }: { mine?: TeamRow; named: TeamRow; theirs?: TeamRow }
) {
  const categories = table.settings.categories;
  return {
    team: mine ? teamSide(mine, categories) : unpairedSide(named, categories),
    opponent: theirs ? teamSide(theirs, categories) : null,
    matchup: mine && theirs ? weekScore(table, mine, theirs) : null,
  };
}

/** The table's week number and whether it is over, being played or still to come. */
export function weekOf(table: TeamTable) {
  return table.scope.kind === "week"
    ? { week: table.scope.week, status: weekStatus(table.settings, table.scope.week) }
    : { week: null, status: null };
}
