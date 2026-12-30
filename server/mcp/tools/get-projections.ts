import { z } from "zod";
import {
  leagueKeySchema,
  playerKeySchema,
  teamKeySchema,
} from "../../../shared/api/daily-stats-values";
import { ValidationError } from "../../../shared/api/errors";
import { getLeagueScope } from "../../services/league-scope-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { projectPlayers } from "../../services/projections-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import {
  matchOut,
  NO_PER_GAME_SOURCE,
  playsToday,
  PROJECTION_SOURCE,
  takeProjectionCall,
  tonightOut,
} from "../projection-values";
import { categoriesOut, withSource } from "../tool-values";
import type { ProjectionToolAccess } from "./projection-access";
import { MATCHUP_VIEW, projectedMatchup } from "./projected-matchup-view";
import { listedPlayersToday, rosterToday } from "./projection-players";
import { refuseInputs } from "./view-inputs";

/** The most players one call may list. */
export const MAX_PROJECTED_PLAYERS = 25;

/** What the description says about where the numbers come from, for both views. */
const PROJECTION_RULES =
  "Projections are Basketball Monster's daily file, read when you call: it covers only today's " +
  "games (US Eastern), has no date of its own, and is the user's personal subscription, so " +
  "never share it. Players are matched to Yahoo by name and NBA team; an unmatched player " +
  "comes back flagged with up to 3 candidate rows, never dropped. Ratio categories are " +
  "projected makes over projected attempts; a category the file doesn't project (3PT% has no " +
  "attempts column) is null with category-not-projected; a ratio with zero projected " +
  "attempts (a 0-minute line) is null with no-projected-attempts. injury is Basketball " +
  "Monster's own word: null (no report), Playing, Probable and Off Injury Report all mean " +
  "expected to play; Questionable, Doubtful, Out, Out for season, Injured and G-League are " +
  "passed on as written. Every listed player, Questionable included, is projected at " +
  "Basketball Monster's full line: there is no discount for the chance they sit. Rest of " +
  "week is null with no-per-game-source: Basketball Monster gives no per-game line beyond " +
  "today, so never multiply today's line by games left. ";

async function askedPlayers(
  input: { teamKey?: string; playerKeys?: string[] },
  context: ToolContext,
  leagueKey: string
) {
  const access = context.dailyStats();
  const today = context.today();
  if (input.playerKeys !== undefined) {
    return {
      teamKey: null,
      ...(await listedPlayersToday(access, leagueKey, input.playerKeys, today)),
    };
  }
  const teamKey = input.teamKey ?? (await findOwnTeamKey(context.leagues, leagueKey));
  return { teamKey, ...(await rosterToday(access, leagueKey, teamKey, today)) };
}

/** The input `get_projections` takes; `playerKeys` and `period` are for the players view only. */
interface ProjectionsInput {
  readonly leagueKey: string;
  readonly view: "players" | "matchup";
  readonly teamKey?: string;
  readonly playerKeys?: string[];
  readonly period?: "tonight" | "restOfWeek";
}

async function projectedPlayers(
  input: ProjectionsInput,
  context: ToolContext,
  access: ProjectionToolAccess
) {
  if (input.teamKey !== undefined && input.playerKeys !== undefined) {
    throw new ValidationError("Give teamKey or playerKeys, not both");
  }
  const period = input.period ?? "tonight";
  const checked = await requireAgentLeague(context, input.leagueKey, input.teamKey);
  takeProjectionCall(access.callLimit, access.userId);
  const leagueKey = checked.leagueKey;
  const [table, asked] = await Promise.all([
    getLeagueScope(context.storage, context.leagues, leagueKey, "current"),
    askedPlayers(input, context, leagueKey),
  ]);
  const projected = await projectPlayers(access.source, asked.players);
  const categories = table.settings.categories;
  return withSource([table.fetchedAt, ...asked.fetchedAt, projected.fetchedAt], {
    source: PROJECTION_SOURCE,
    projectionsFetchedAt: projected.fetchedAt,
    leagueKey,
    teamKey: asked.teamKey,
    date: context.today(),
    period,
    categories: categoriesOut(categories),
    players: projected.players.map((entry, index) => {
      const { selectedPosition, starting } = asked.players[index] ?? {};
      const game = asked.games.get(entry.player.playerKey);
      return {
        ...entry.player,
        ...(selectedPosition === undefined ? {} : { selectedPosition, starting }),
        match: matchOut(entry, playsToday(entry, game)),
        tonight: tonightOut(entry, game, categories),
        ...(period === "restOfWeek" ? { restOfWeek: NO_PER_GAME_SOURCE } : {}),
      };
    }),
  });
}

async function projections(
  input: ProjectionsInput,
  context: ToolContext,
  access: ProjectionToolAccess
): Promise<object> {
  if (input.view === "players") {
    return projectedPlayers(input, context, access);
  }
  refuseInputs(input.view, input, ["playerKeys", "period"]);
  return projectedMatchup(input, context, access);
}

/** `get_projections`: Basketball Monster's projections tonight, per player or added to this week's matchup. */
export function getProjectionsTool(access: ProjectionToolAccess) {
  return defineTool({
    name: "get_projections",
    title: "Get Basketball Monster projections",
    description:
      "The user's Basketball Monster projections for today's games. view players (the default): " +
      "each player's line. view matchup: this week's head-to-head with tonight added. " +
      "View players: a team's roster today " +
      "(teamKey, the user's own when left out) or up to 25 listed playerKeys (not both). Per " +
      "player: playerKey, name, NBA team, selectedPosition (the roster slot) and starting (roster only), how they were matched " +
      "(matched, override, or unmatched with candidates; null when they have no game), and " +
      "tonight: plays (projected minutes over 0), minutes, opponent, Basketball Monster's injury " +
      "status, the Yahoo game, and a projected value in each league category; or null with " +
      "no-game-tonight, not-in-basketball-monster or unmatched. tonight is the full-game line " +
      "for everyone whose team plays today, even once the game has started or finished; " +
      "view matchup counts started games from Yahoo instead. period restOfWeek adds " +
      "a restOfWeek value to each player next to tonight; it doesn't replace tonight (see " +
      "below). " +
      `View matchup: ${MATCHUP_VIEW}` +
      PROJECTION_RULES +
      AGENT_RULES,
    input: {
      leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
      view: z
        .enum(["players", "matchup"])
        .default("players")
        .describe(
          "players: each player's line; matchup: this week's head-to-head with tonight added"
        ),
      teamKey: teamKeySchema
        .optional()
        .describe(
          "A team of that league; the user's own when neither this nor playerKeys is given"
        ),
      playerKeys: z
        .array(playerKeySchema)
        .min(1)
        .max(MAX_PROJECTED_PLAYERS)
        .optional()
        .describe("players only: up to 25 Yahoo player keys, for example from search_players"),
      period: z
        .enum(["tonight", "restOfWeek"])
        .optional()
        .describe("players only: tonight when left out"),
    },
    run: (input, context) => projections(input, context, access),
  });
}
