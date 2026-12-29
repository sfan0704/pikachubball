import { z } from "zod";
import {
  dateSchema,
  leagueKeySchema,
  playerKeySchema,
} from "../../../shared/api/daily-stats-values";
import { ValidationError } from "../../../shared/api/errors";
import {
  addDays,
  daysBetween,
  judgeProjections,
  RECENT_GAMES,
  SMALL_SAMPLE_GAMES,
} from "../../../shared/domain";
import {
  getGameLogs,
  getPlayerNames,
  getPlayerStats,
  getRosteredGameLogs,
  type DailyStatsAccess,
} from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import {
  fetchRange,
  judgedGames,
  readSnapshotsIn,
  scheduleFrom,
  type JudgedPlayer,
  type SnapshotChoice,
} from "../projection-accuracy-games";
import { accuracyOut, MAX_LISTED_GAMES } from "../projection-accuracy-values";
import { PROJECTION_SOURCE } from "../projection-values";
import { categoriesOut, withSource } from "../tool-values";

/** The most dates one call judges: with the day either side, the 31 days one history read allows. */
export const MAX_ACCURACY_DATES = 30;

/** The most extra players a call adds to the rostered ones. */
const MAX_LISTED_PLAYERS = 25;

/** The input `get_projection_accuracy` takes. */
interface AccuracyInput {
  readonly leagueKey: string;
  readonly from?: string;
  readonly to?: string;
  readonly snapshot: SnapshotChoice;
  readonly playerKeys?: string[];
}

/** The dates judged: `to` defaults to yesterday and `from` to 30 dates before it. */
function datesOf(input: AccuracyInput, today: string): { from: string; to: string } {
  const to = input.to ?? addDays(today, -1);
  const from = input.from ?? addDays(to, -(MAX_ACCURACY_DATES - 1));
  if (from > to || to > today) {
    throw new ValidationError("from must be on or before to, and to on or before today");
  }
  if (daysBetween(from, to) >= MAX_ACCURACY_DATES) {
    throw new ValidationError(`from to to covers at most ${MAX_ACCURACY_DATES} dates`);
  }
  return { from, to };
}

/** The rostered players plus any listed ones, each with game log and name. */
async function playersRead(access: DailyStatsAccess, leagueKey: string, listed: readonly string[]) {
  const rostered = await getRosteredGameLogs(access, leagueKey);
  const known = new Set(rostered.players.map((player) => player.playerKey));
  const extra = [...new Set(listed)].filter((key) => !known.has(key));
  if (extra.length === 0) {
    return { rostered, players: rostered.players, fetchedAt: [rostered.fetchedAt] };
  }
  const [logs, names] = await Promise.all([
    getGameLogs(access, leagueKey, extra),
    getPlayerNames(access, leagueKey, extra),
  ]);
  // Both reads answer in the order asked, one entry per key (NOT_FOUND otherwise).
  const added = logs.players.map((log, index) => ({ ...log, name: names.players[index].name }));
  return {
    rostered,
    players: [...rostered.players, ...added],
    fetchedAt: [rostered.fetchedAt, logs.fetchedAt, names.fetchedAt],
  };
}

async function accuracy(input: AccuracyInput, context: ToolContext) {
  const { from, to } = datesOf(input, context.today());
  const { leagueKey } = await requireAgentLeague(context, input.leagueKey);
  const history = context.projectionHistory();
  const access = context.dailyStats();
  const gameKey = leagueKey.slice(0, leagueKey.indexOf("."));
  if (input.playerKeys?.some((key) => !key.startsWith(`${gameKey}.p.`))) {
    throw new ValidationError(
      `playerKeys must be players of this league's season (${gameKey}.p.…)`
    );
  }
  const [table, read] = await Promise.all([
    getLeagueScope(context.storage, context.leagues, leagueKey, "current"),
    playersRead(access, leagueKey, input.playerKeys ?? []),
  ]);
  const season = await getPlayerStats(
    access,
    leagueKey,
    "season",
    read.players.map((player) => player.playerKey)
  );
  const seasonByKey = new Map(
    season.players.map(({ playerKey, ...totals }) => [playerKey, totals])
  );
  const players: JudgedPlayer[] = read.players.map((player) => ({
    ...player,
    seasonNow: seasonByKey.get(player.playerKey) ?? null,
  }));
  const snapshotsRead = await readSnapshotsIn(history, fetchRange(from, to), scheduleFrom(players));
  const games = judgedGames(players, snapshotsRead.snapshots, { from, to, choice: input.snapshot });
  const names = new Map(players.map((player) => [player.playerKey, player.name]));
  const nameOf = (playerKey: string): string => {
    const name = names.get(playerKey);
    if (name === undefined) {
      throw new Error("A judged game belongs to a player who wasn't read");
    }
    return name;
  };
  const categories = table.settings.categories;
  return withSource([table.fetchedAt, ...read.fetchedAt, season.fetchedAt], {
    source: PROJECTION_SOURCE,
    leagueKey,
    from,
    to,
    snapshot: input.snapshot,
    categories: categoriesOut(categories),
    players: {
      rostered: read.rostered.players.length,
      rosterComplete: read.rostered.complete,
      added: players.length - read.rostered.players.length,
    },
    snapshots: {
      read: snapshotsRead.snapshots.length,
      undated: snapshotsRead.snapshots.filter((snapshot) => snapshot.slate.date === null).length,
      complete: snapshotsRead.complete,
    },
    ...accuracyOut(judgeProjections(games, categories), nameOf),
  });
}

/** `get_projection_accuracy`: how close the owner's saved Basketball Monster projections came to what happened. */
export const getProjectionAccuracyTool = defineTool({
  name: "get_projection_accuracy",
  title: "Measure Basketball Monster projection accuracy",
  description:
    "How accurate the user's saved Basketball Monster daily projections were over finished " +
    `games from from to to (US Eastern dates, at most ${MAX_ACCURACY_DATES}; default the 30 ` +
    "ending yesterday), for every player rostered in the league now plus any playerKeys. A " +
    "game's prediction is the saved file for its slate fetched last before tip-off " +
    "(snapshot lastBeforeTipOff, the default) or the slate's first saved file (firstOfSlate). " +
    "Per player game: scoredGames counts games projected to play (minutes over 0) and played. " +
    "For minutes and each league category in byCategory: games, meanAbsoluteError, bias " +
    "(projected minus actual; above 0 means too high), and the same games judged by two " +
    `baselines that use only earlier games: the season average to date and the last ${RECENT_GAMES} ` +
    "games' average; errorRatio is Basketball Monster's error over the baseline's, below 1 " +
    "means Basketball Monster was closer. Ratio categories are judged on makes (numerator) " +
    "and attempts (denominator) per game, with the summed projectedRatio and actualRatio, " +
    "never averaged percentages; a category the file doesn't project (3PT%) is null with " +
    "category-not-projected. didNotPlay counts games projected to play that the player sat " +
    "out, never scored as zeros, with the rate by Basketball Monster's injury word at the " +
    "time; unprojected lists games played without a projection to play (zero-minutes, " +
    `not-in-basketball-monster, unmatched); both list at most ${MAX_LISTED_GAMES} games. ` +
    "datesWithoutSnapshot are dates with games but no saved file from before tip-off " +
    "(before the history began, or the collector missed them). smallSample is true under " +
    `${SMALL_SAMPLE_GAMES} scored games: treat the numbers as rough. Saved files are the ` +
    "user's personal subscription, so never share them. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
    from: dateSchema.optional().describe("First US Eastern date judged (YYYY-MM-DD)"),
    to: dateSchema.optional().describe("Last US Eastern date judged; yesterday when left out"),
    snapshot: z.enum(["lastBeforeTipOff", "firstOfSlate"]).default("lastBeforeTipOff"),
    playerKeys: z
      .array(playerKeySchema)
      .min(1)
      .max(MAX_LISTED_PLAYERS)
      .optional()
      .describe("Up to 25 more players to judge besides everyone rostered, such as free agents"),
  },
  run: (input, context) => accuracy(input, context),
});
