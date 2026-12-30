import { z } from "zod";
import { leagueKeySchema, teamKeySchema } from "../../../shared/api/daily-stats-values";
import { NotFoundError, ValidationError } from "../../../shared/api/errors";
import {
  addDays,
  categoryTotals,
  compareCategories,
  countedTotals,
  gamesPlayed,
  isSeasonWeek,
  opponentOf,
  pairingFor,
  weekOutcome,
  weekPlayers,
  weekStatus,
  weekValue,
  type LeagueCategory,
  type TeamRow,
  type TeamTable,
} from "../../../shared/domain";
import {
  getTeamDay,
  getTeamDays,
  getWeeks,
  type DailyStatsAccess,
} from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { requireAgentLeague } from "../agent-access";
import type { LeagueScope } from "../../../shared/api/league-scope";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import { categoriesOut, categoryValues, knownValue, withSource } from "../tool-values";
import { gamesOn, playerDays, rosterKeys, rosterOn } from "./team-day-players";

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

function leaderOf(result: "win" | "loss" | "tie" | "unavailable") {
  const LEADERS = { win: "mine", loss: "theirs", tie: "tied", unavailable: "unknown" } as const;
  return LEADERS[result];
}

/** Both rosters on one date, with each team's counted totals for that date. */
async function dayBoards(
  access: DailyStatsAccess,
  leagueKey: string,
  teamKeys: readonly string[],
  date: string,
  { categories, isToday }: { categories: readonly LeagueCategory[]; isToday: boolean }
) {
  const days = await Promise.all(teamKeys.map((team) => getTeamDay(access, leagueKey, team, date)));
  const games = await gamesOn(access, leagueKey, rosterKeys(days), date);
  return {
    fetchedAt: [...days.map((day) => day.fetchedAt), ...games.fetchedAt],
    teams: days.map((day) => ({
      teamKey: day.teamKey,
      dayTotals: categoryValues(
        categoryTotals(countedTotals(playerDays([day]), categories), categories),
        categories
      ),
      players: rosterOn(day, games, categories, isToday),
    })),
  };
}

/** Both teams' players' counted weeks so far: each player's starting-slot games and counted values. */
async function weekBoards(
  access: DailyStatsAccess,
  leagueKey: string,
  teamKeys: readonly string[],
  { categories, today }: { categories: readonly LeagueCategory[]; today: string }
) {
  const { weeks, fetchedAt } = await getWeeks(access, leagueKey);
  const bounds = weeks.find(({ start, end }) => start <= today && today <= end);
  if (bounds === undefined) {
    throw new NotFoundError("A scoring week holding today");
  }
  const ranges = await Promise.all(
    teamKeys.map((team) => getTeamDays(access, leagueKey, team, { from: bounds.start, to: today }))
  );
  return {
    fetchedAt: [fetchedAt, ...ranges.map((range) => range.fetchedAt)],
    week: { week: bounds.week, start: bounds.start, end: bounds.end },
    teams: ranges.map((range, index) => {
      const names = new Map(
        range.days.flatMap((day) => day.players.map(({ player }) => [player.playerKey, player]))
      );
      return {
        teamKey: teamKeys[index],
        players: weekPlayers(playerDays(range.days), bounds, new Set(), categories).map(
          (player) => ({
            playerKey: player.playerKey,
            name: names.get(player.playerKey)?.name ?? null,
            nbaTeam: names.get(player.playerKey)?.nbaTeam ?? null,
            stillOnRoster: player.group !== "dropped",
            gamesPlayedOnRoster: player.games,
            countedGames: player.countedGames,
            counted: Object.fromEntries(
              categories.map((category) => [
                category.statId,
                knownValue(weekValue(player, category)),
              ])
            ),
          })
        ),
      };
    }),
  };
}

/** The players' side of the matchup for the day asked for. */
function boardsFor(
  day: "today" | "yesterday" | "week",
  context: ToolContext,
  leagueKey: string,
  teamKeys: readonly string[],
  categories: readonly LeagueCategory[]
) {
  const access = context.dailyStats();
  const today = context.today();
  if (day === "week") {
    return weekBoards(access, leagueKey, teamKeys, { categories, today });
  }
  const date = day === "today" ? today : addDays(today, -1);
  return dayBoards(access, leagueKey, teamKeys, date, { categories, isToday: day === "today" });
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
async function weekTables(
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
function teamsIn(table: TeamTable, current: TeamTable, teamKey: string) {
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
function headToHead(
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
function weekOf(table: TeamTable) {
  return table.scope.kind === "week"
    ? { week: table.scope.week, status: weekStatus(table.settings, table.scope.week) }
    : { week: null, status: null };
}

/** `get_matchup`: a week's head-to-head (this week by default), and this week's players for today, yesterday or the week. */
export const getMatchupTool = defineTool({
  name: "get_matchup",
  title: "Get a week's matchup",
  description:
    "A scoring week's head-to-head for a team (the user's own when teamKey is left out; " +
    "this week when week is left out): both teams' names, Yahoo's week totals in each " +
    "category and who leads it (in a finished week, who won it), the score, result (Yahoo's " +
    "official win, loss or tie for the team; null until decided), status (finished, " +
    "in-progress, not-started) and games played and left (starting slots). A future week " +
    "gives the opponent only; a week with no opponent (a bye, or a playoff week not yet " +
    "set) has opponent and matchup null. Players are for this week only (null for another " +
    "week): with day today or yesterday, both rosters that date: each player's selectedPosition (their slot), starting or not, eligiblePositions, the " +
    "player's line and their game (scheduled with tip-off, live, final), and each team's " +
    "counted totals that date. With day week, each player's counted games and values so " +
    "far this week. For every week's opponent at once, call get_schedule. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
    teamKey: teamKeySchema
      .optional()
      .describe("A team of that league; the user's own when left out"),
    week: z
      .number()
      .int()
      .positive()
      .max(52)
      .optional()
      .describe("A scoring week number, past or future; this week when left out"),
    day: z
      .enum(["today", "yesterday", "week"])
      .default("today")
      .describe("Which players' view to give; this week only"),
  },
  async run(input, context) {
    const checked = await requireAgentLeague(context, input.leagueKey, input.teamKey);
    const teamKey = checked.teamKey ?? (await findOwnTeamKey(context.leagues, checked.leagueKey));
    const { current, table } = await weekTables(context, checked.leagueKey, input.week);
    const teams = teamsIn(table, current, teamKey);
    const isThisWeek = table === current;
    const teamKeys = teams.theirs ? [teamKey, teams.theirs.teamKey] : [teamKey];
    const { fetchedAt, ...players } = isThisWeek
      ? await boardsFor(input.day, context, checked.leagueKey, teamKeys, table.settings.categories)
      : { fetchedAt: [] };
    return withSource([table.fetchedAt, current.fetchedAt, ...fetchedAt], {
      leagueKey: checked.leagueKey,
      ...weekOf(table),
      day: isThisWeek ? input.day : null,
      categories: categoriesOut(table.settings.categories),
      ...headToHead(table, teams),
      players: isThisWeek ? players : null,
    });
  },
});
