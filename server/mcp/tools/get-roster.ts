import { dateSchema, leagueKeySchema, teamKeySchema } from "../../../shared/api/daily-stats-values";
import { getTeamDay } from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { requireAgentLeague } from "../agent-access";
import { gamesOnDate, readGameLogs } from "../game-logs";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { categoriesOut, withSource } from "../tool-values";
import { rosterKeys, rosterOn } from "./team-day-players";

/** `get_roster`: one team's lineup on a date, with each player's line and game. */
export const getRosterTool = defineTool({
  name: "get_roster",
  title: "Get a team's roster and lineup",
  description:
    "One team's roster and lineup on a date: each player's playerKey, name, NBA team, " +
    "eligiblePositions (every position they can fill), selectedPosition (the one slot they are " +
    "in that date, such as PG, G, Util, BN, IL or IL+), starting (whether that slot counts " +
    "for the team; the starting lineup is the players with starting true), injury status (today " +
    "only), that date's stat line in the league's categories and their NBA game (opponent, " +
    "scheduled with tip-off, live, or final). teamKey defaults to the user's own team and date " +
    "to today; date can be any past date of the season, for that day's lineup and lines. " +
    "Injury status is today's only, so it is left out on other dates. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
    teamKey: teamKeySchema
      .optional()
      .describe("A team of that league; the user's own when left out"),
    date: dateSchema.optional().describe("A US Eastern date, YYYY-MM-DD; today when left out"),
  },
  async run(input, context) {
    const { storage, leagues } = context;
    const checked = await requireAgentLeague(context, input.leagueKey, input.teamKey);
    const teamKey = checked.teamKey ?? (await findOwnTeamKey(leagues, checked.leagueKey));
    const today = context.today();
    const date = input.date ?? today;
    const access = context.dailyStats();
    const [table, day] = await Promise.all([
      getLeagueScope(storage, leagues, checked.leagueKey, "current"),
      getTeamDay(access, checked.leagueKey, teamKey, date),
    ]);
    const games = gamesOnDate(
      await readGameLogs(access, checked.leagueKey, rosterKeys([day])),
      date
    );
    const categories = table.settings.categories;
    return withSource([table.fetchedAt, day.fetchedAt, ...games.fetchedAt], {
      leagueKey: checked.leagueKey,
      teamKey,
      teamName: table.teams.find((team) => team.teamKey === teamKey)?.teamName ?? null,
      date,
      categories: categoriesOut(categories),
      players: rosterOn(day, games, categories, date === today),
    });
  },
});
