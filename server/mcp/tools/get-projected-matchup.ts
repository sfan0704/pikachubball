import { leagueKeySchema, teamKeySchema } from "../../../shared/api/daily-stats-values";
import { NotFoundError } from "../../../shared/api/errors";
import {
  addTotals,
  categoryTotals,
  compareCategories,
  countedTotals,
  opponentOf,
  projectedTotals,
  type LeagueCategory,
  type StatTotals,
  type TeamTable,
} from "../../../shared/domain";
import type { TeamDaysResponse } from "../../../shared/api/daily-stats";
import { getTeamDays, getWeeks } from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { projectPlayers, type ProjectedPlayer } from "../../services/projections-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import {
  NO_PER_GAME_SOURCE,
  PROJECTION_SOURCE,
  projectionLine,
  takeProjectionCall,
  totalsValue,
  unprojectedReason,
} from "../projection-values";
import { categoriesOut, withSource } from "../tool-values";
import { PROJECTION_RULES } from "./get-projections";
import type { ProjectionToolAccess } from "./projection-access";
import { gamesOn, playerDays, rosterKeys, type GamesOnDate } from "./team-day-players";

/** The scoring week holding today, and each team's days in it so far. */
async function weekSoFar(context: ToolContext, leagueKey: string, teamKeys: readonly string[]) {
  const access = context.dailyStats();
  const today = context.today();
  const { weeks, fetchedAt } = await getWeeks(access, leagueKey);
  const bounds = weeks.find(({ start, end }) => start <= today && today <= end);
  if (bounds === undefined) {
    throw new NotFoundError("A scoring week holding today");
  }
  const ranges = await Promise.all(
    teamKeys.map((team) => getTeamDays(access, leagueKey, team, { from: bounds.start, to: today }))
  );
  const todays = ranges.flatMap((range) => range.days.filter((day) => day.date === today));
  const games = await gamesOn(access, leagueKey, rosterKeys(todays), today);
  return { fetchedAt: [fetchedAt, ...ranges.map((r) => r.fetchedAt)], bounds, ranges, games };
}

/** Today's starting players whose game hasn't started: the ones a projection still adds to. */
function playersStillToPlay(range: TeamDaysResponse, games: GamesOnDate, today: string) {
  const day = range.days.find((entry) => entry.date === today);
  return (day?.players ?? []).filter(
    ({ player, isStartingSlot }) =>
      isStartingSlot && games.byPlayer.get(player.playerKey)?.state.kind === "scheduled"
  );
}

/** One team's side: counted so far, projected tonight, expected after tonight, and who wasn't projected. */
function teamProjection(
  range: TeamDaysResponse,
  stillToPlay: readonly ProjectedPlayer[],
  categories: readonly LeagueCategory[]
) {
  const counted = countedTotals(playerDays(range.days), categories);
  const lines = stillToPlay.flatMap(({ match }) =>
    match.status === "unmatched" ? [] : [projectionLine(match.projection)]
  );
  const tonight = projectedTotals(lines, categories);
  return {
    counted,
    tonight,
    expected: addTotals(counted, tonight),
    unprojected: stillToPlay
      .filter(({ match }) => match.status === "unmatched")
      .map((entry) => ({
        playerKey: entry.player.playerKey,
        name: entry.player.name,
        reason: unprojectedReason(entry),
      })),
  };
}

type TeamProjection = ReturnType<typeof teamProjection>;

function sideOut(
  table: TeamTable,
  teamKey: string,
  side: TeamProjection,
  { categories, lastDay }: { categories: readonly LeagueCategory[]; lastDay: boolean }
) {
  const value = (totals: StatTotals, category: LeagueCategory) => totalsValue(totals, category);
  return {
    teamKey,
    teamName: table.teams.find((team) => team.teamKey === teamKey)?.teamName ?? null,
    byCategory: Object.fromEntries(
      categories.map((category) => [
        category.statId,
        {
          countedSoFar: value(side.counted, category),
          projectedTonight: value(side.tonight, category),
          expectedAfterTonight: value(side.expected, category),
          expectedFinal: lastDay ? value(side.expected, category) : NO_PER_GAME_SOURCE,
        },
      ])
    ),
    unprojectedPlayers: side.unprojected,
  };
}

const LEADERS = { win: "mine", loss: "theirs", tie: "tied", unavailable: "unknown" } as const;

/** Who is expected to lead each category after tonight, and the expected score. */
function expectedMatchup(
  categories: readonly LeagueCategory[],
  mine: TeamProjection,
  theirs: TeamProjection,
  lastDay: boolean
) {
  const comparison = compareCategories(
    categories,
    categoryTotals(mine.expected, categories),
    categoryTotals(theirs.expected, categories)
  );
  return {
    expectedScoreAfterTonight: comparison.score,
    byCategory: Object.fromEntries(
      comparison.categories.map((entry) => [
        entry.category.statId,
        {
          expectedLeaderAfterTonight: LEADERS[entry.result],
          expectedWinner: lastDay ? LEADERS[entry.result] : NO_PER_GAME_SOURCE,
        },
      ])
    ),
  };
}

async function projectedMatchup(
  input: { leagueKey: string; teamKey?: string },
  context: ToolContext,
  access: ProjectionToolAccess
) {
  const checked = await requireAgentLeague(context, input.leagueKey, input.teamKey);
  takeProjectionCall(access.callLimit, access.userId);
  const leagueKey = checked.leagueKey;
  const teamKey = checked.teamKey ?? (await findOwnTeamKey(context.leagues, leagueKey));
  const table = await getLeagueScope(context.storage, context.leagues, leagueKey, "current");
  const opponentKey = opponentOf(table, teamKey);
  if (opponentKey === null) {
    throw new NotFoundError("This week's opponent");
  }
  const today = context.today();
  const week = await weekSoFar(context, leagueKey, [teamKey, opponentKey]);
  const toPlay = week.ranges.map((range) => playersStillToPlay(range, week.games, today));
  const projected = await projectPlayers(
    access.source,
    toPlay.flatMap((players) => players.map(({ player }) => player))
  );
  // projectPlayers answers in the order asked: the user's team's players first.
  const mineCount = toPlay[0]?.length ?? 0;
  const [mine, theirs] = week.ranges.map((range, index) =>
    teamProjection(
      range,
      index === 0 ? projected.players.slice(0, mineCount) : projected.players.slice(mineCount),
      table.settings.categories
    )
  ) as [TeamProjection, TeamProjection];
  const categories = table.settings.categories;
  const lastDay = today === week.bounds.end;
  return withSource(
    [table.fetchedAt, ...week.fetchedAt, ...week.games.fetchedAt, projected.fetchedAt],
    {
      source: PROJECTION_SOURCE,
      projectionsFetchedAt: projected.fetchedAt,
      leagueKey,
      week: { week: week.bounds.week, start: week.bounds.start, end: week.bounds.end },
      date: today,
      categories: categoriesOut(categories),
      team: sideOut(table, teamKey, mine, { categories, lastDay }),
      opponent: sideOut(table, opponentKey, theirs, { categories, lastDay }),
      matchup: expectedMatchup(categories, mine, theirs, lastDay),
    }
  );
}

/** `get_projected_matchup`: this week's matchup with tonight's Basketball Monster projections added. */
export function getProjectedMatchupTool(access: ProjectionToolAccess) {
  return defineTool({
    name: "get_projected_matchup",
    title: "Get this week's matchup with tonight's projections",
    description:
      "This scoring week's head-to-head for a team (the user's own when teamKey is left out) " +
      "with Basketball Monster's projections for tonight added. Per category for both teams: " +
      "countedSoFar (starting-slot stats this week, today's finished and live games included), " +
      "projectedTonight (starting-slot players today whose game hasn't started; a live game is " +
      "counted from Yahoo only, unlike get_projections, which shows every game's full line), expectedAfterTonight, and expectedFinal; plus the players with " +
      "a game still to play who couldn't be projected. matchup gives each category's expected " +
      "leader after tonight and the expected score. expectedFinal and expectedWinner are null " +
      "with no-per-game-source except on the week's last day. " +
      PROJECTION_RULES +
      AGENT_RULES,
    input: {
      leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
      teamKey: teamKeySchema
        .optional()
        .describe("A team of that league; the user's own when left out"),
    },
    run: (input, context) => projectedMatchup(input, context, access),
  });
}
