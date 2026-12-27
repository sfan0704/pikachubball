import { z } from "zod";
import { leagueKeySchema, teamKeySchema } from "../../../shared/api/daily-stats-values";
import { NotFoundError } from "../../../shared/api/errors";
import {
  addDays,
  categoryTotals,
  compareCategories,
  countedTotals,
  gamesPlayed,
  opponentOf,
  weekPlayers,
  weekValue,
  type LeagueCategory,
  type PlayerDay,
  type TeamRow,
  type TeamTable,
} from "../../../shared/domain";
import type { TeamDayResponse } from "../../../shared/api/daily-stats";
import {
  getTeamDay,
  getTeamDays,
  getWeeks,
  type DailyStatsAccess,
} from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import { categoriesOut, categoryValues, knownValue, withSource } from "../tool-values";
import { gamesOn, rosterKeys, rosterOn } from "./team-day-players";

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
  return {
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

/** The players' days of one team, as the counting rules take them. */
function playerDays(days: readonly Omit<TeamDayResponse, "fetchedAt">[]): PlayerDay[] {
  return days.flatMap((day) =>
    day.players.map(({ player, slot, isStartingSlot, line }) => ({
      playerKey: player.playerKey,
      date: day.date,
      slot,
      isStartingSlot,
      line,
    }))
  );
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

/** `get_matchup`: this week's head-to-head, and the players' side of it for today, yesterday or the week. */
export const getMatchupTool = defineTool({
  name: "get_matchup",
  title: "Get this week's matchup",
  description:
    "This scoring week's head-to-head for a team (the user's own when teamKey is left out): " +
    "both teams' names, Yahoo's week totals in each category and who leads it, the score, " +
    "and games played and left (starting slots). With day today or yesterday, also both " +
    "rosters that date: slot, starting or not, the player's line and their game (scheduled " +
    "with tip-off, live, final), and each team's counted totals that date. With day week, each " +
    "player's counted games and values so far this week. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
    teamKey: teamKeySchema
      .optional()
      .describe("A team of that league; the user's own when left out"),
    day: z.enum(["today", "yesterday", "week"]).default("today"),
  },
  async run(input, context) {
    const { storage, leagues } = context;
    const checked = await requireAgentLeague(context, input.leagueKey, input.teamKey);
    const teamKey = checked.teamKey ?? (await findOwnTeamKey(leagues, checked.leagueKey));
    const table = await getLeagueScope(storage, leagues, checked.leagueKey, "current");
    const categories = table.settings.categories;
    const mine = table.teams.find((team) => team.teamKey === teamKey);
    if (mine === undefined) {
      throw new NotFoundError("That team");
    }
    const opponentKey = opponentOf(table, teamKey);
    const theirs = table.teams.find((team) => team.teamKey === opponentKey);
    const teamKeys = theirs ? [teamKey, theirs.teamKey] : [teamKey];
    const { fetchedAt, ...players } = await boardsFor(
      input.day,
      context,
      checked.leagueKey,
      teamKeys,
      categories
    );
    return withSource([table.fetchedAt, ...fetchedAt], {
      leagueKey: checked.leagueKey,
      week: table.scope.kind === "week" ? table.scope.week : null,
      day: input.day,
      categories: categoriesOut(categories),
      team: teamSide(mine, categories),
      opponent: theirs ? teamSide(theirs, categories) : null,
      matchup: theirs ? weekScore(table, mine, theirs) : null,
      players,
    });
  },
});
