import { z } from "zod";
import { leagueKeySchema, teamKeySchema } from "../../../shared/api/daily-stats-values";
import {
  addDays,
  categoryTotals,
  countedTotals,
  weekPlayers,
  weekValue,
  type LeagueCategory,
} from "../../../shared/domain";
import { getTeamDay, type DailyStatsAccess } from "../../services/daily-stats-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import { gamesOnDate, readGameLogs } from "../game-logs";
import { headToHead, teamsIn, weekOf, weekTables } from "../matchup-summary";
import { categoriesOut, categoryValues, knownValue, withSource } from "../tool-values";
import { playerDays, rosterKeys, rosterOn, weekToDate } from "./team-day-players";

/** Both rosters on one date, with each team's counted totals for that date. */
async function dayBoards(
  access: DailyStatsAccess,
  leagueKey: string,
  teamKeys: readonly string[],
  date: string,
  { categories, isToday }: { categories: readonly LeagueCategory[]; isToday: boolean }
) {
  const days = await Promise.all(teamKeys.map((team) => getTeamDay(access, leagueKey, team, date)));
  const games = gamesOnDate(await readGameLogs(access, leagueKey, rosterKeys(days)), date);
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
  const { fetchedAt, week, ranges } = await weekToDate(access, leagueKey, teamKeys, today);
  return {
    fetchedAt,
    week,
    teams: ranges.map((range, index) => {
      const names = new Map(
        range.days.flatMap((day) => day.players.map(({ player }) => [player.playerKey, player]))
      );
      return {
        teamKey: teamKeys[index],
        players: weekPlayers(playerDays(range.days), week, new Set(), categories).map((player) => ({
          playerKey: player.playerKey,
          name: names.get(player.playerKey)?.name ?? null,
          nbaTeam: names.get(player.playerKey)?.nbaTeam ?? null,
          stillOnRoster: player.group !== "dropped",
          gamesPlayedOnRoster: player.games,
          countedGames: player.countedGames,
          counted: Object.fromEntries(
            categories.map((category) => [category.statId, knownValue(weekValue(player, category))])
          ),
        })),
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
