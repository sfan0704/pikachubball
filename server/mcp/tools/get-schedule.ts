import { leagueKeySchema, teamKeySchema } from "../../../shared/api/daily-stats-values";
import { NotFoundError } from "../../../shared/api/errors";
import {
  allSeasonWeeks,
  compareCategories,
  pairingFor,
  weekOutcome,
  weekStatus,
  type TeamTable,
} from "../../../shared/domain";
import { getWeeks } from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import { withSource } from "../tool-values";

type WeekDates = { readonly week: number; readonly start: string; readonly end: string };

/** Every scoring week's table: this week's is reused, the others are read in parallel. */
async function seasonTables(
  { storage, leagues }: ToolContext,
  leagueKey: string,
  current: TeamTable
): Promise<{ week: number; table: TeamTable }[]> {
  const { currentWeek } = current.settings;
  return Promise.all(
    allSeasonWeeks(current.settings).map(async (week) => ({
      week,
      table:
        week === currentWeek ? current : await getLeagueScope(storage, leagues, leagueKey, week),
    }))
  );
}

/** The week's category score from the team's side; null before the week starts or without both teams. */
function scoreOf(table: TeamTable, teamKey: string, opponentKey: string | undefined) {
  const mine = table.teams.find((team) => team.teamKey === teamKey);
  const theirs = table.teams.find((team) => team.teamKey === opponentKey);
  return mine && theirs
    ? compareCategories(table.settings.categories, mine.categoryValues, theirs.categoryValues).score
    : null;
}

/** One week of a team's schedule: dates, status, opponent and, once started, the score and result. */
function scheduleWeek(
  { week, table }: { week: number; table: TeamTable },
  teamKey: string,
  dates: WeekDates | undefined
) {
  const status = weekStatus(table.settings, week);
  const pairing = pairingFor(table, teamKey);
  const opponentKey = pairing?.teamKeys.find((key) => key !== teamKey);
  const theirs = table.teams.find((team) => team.teamKey === opponentKey);
  return {
    week,
    start: dates?.start ?? null,
    end: dates?.end ?? null,
    status,
    opponent: theirs ? { teamKey: theirs.teamKey, teamName: theirs.teamName } : null,
    ...(status === "not-started"
      ? { score: null, result: null }
      : {
          score: scoreOf(table, teamKey, opponentKey),
          result: pairing ? weekOutcome(pairing, teamKey) : null,
        }),
  };
}

/** `get_schedule`: a team's opponent in every scoring week, with the result of each week played. */
export const getScheduleTool = defineTool({
  name: "get_schedule",
  title: "Get a team's season schedule",
  description:
    "A team's head-to-head schedule for the whole season (the user's own team when teamKey " +
    "is left out): every scoring week with its first and last date, status (finished, " +
    "in-progress, not-started) and opponent (teamKey and name). Finished and in-progress " +
    "weeks add the category score (wins, losses, ties; complete false while a category is " +
    "unknown) and result (Yahoo's official win, loss or tie; null until decided). Future " +
    "weeks give the opponent only. A week with no opponent (a bye, or a playoff week Yahoo " +
    "hasn't set yet) has opponent null. It reads every week of the season, so it is slower; " +
    "for one week's category totals, call get_matchup with that week. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
    teamKey: teamKeySchema
      .optional()
      .describe("A team of that league; the user's own when left out"),
  },
  async run(input, context) {
    const checked = await requireAgentLeague(context, input.leagueKey, input.teamKey);
    const { storage, leagues } = context;
    const [teamKey, current, { weeks, fetchedAt }] = await Promise.all([
      checked.teamKey ?? findOwnTeamKey(leagues, checked.leagueKey),
      getLeagueScope(storage, leagues, checked.leagueKey, "current"),
      getWeeks(context.dailyStats(), checked.leagueKey),
    ]);
    const tables = await seasonTables(context, checked.leagueKey, current);
    // A team without a pairing in a week (a bye, or out of the playoffs) is missing from its table.
    const team = tables.flatMap(({ table }) => table.teams).find((row) => row.teamKey === teamKey);
    if (team === undefined) {
      throw new NotFoundError("That team");
    }
    return withSource([fetchedAt, ...tables.map(({ table }) => table.fetchedAt)], {
      leagueKey: checked.leagueKey,
      team: { teamKey: team.teamKey, teamName: team.teamName },
      currentWeek: current.settings.currentWeek,
      weeks: tables.map((entry) =>
        scheduleWeek(
          entry,
          teamKey,
          weeks.find(({ week }) => week === entry.week)
        )
      ),
    });
  },
});
