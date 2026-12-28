import { z } from "zod";
import type { GameLogsResponse } from "../../../shared/api/daily-stats";
import { leagueKeySchema, playerKeySchema } from "../../../shared/api/daily-stats-values";
import type { CountValue, LeagueCategory } from "../../../shared/domain";
import { getGameLogs } from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { categoriesOut, gameOut, lineValues, withSource, type AgentValue } from "../tool-values";

/** At most one Yahoo page of players a call, as search_players pages them. */
const MAX_PLAYERS = 25;

const input = {
  leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
  playerKeys: z
    .array(playerKeySchema)
    .min(1)
    .max(MAX_PLAYERS)
    .refine((keys) => new Set(keys).size === keys.length, "player keys must not repeat")
    .describe("Up to 25 playerKeys from search_players, get_roster or get_matchup"),
};

type LoggedPlayer = GameLogsResponse["players"][number];

/** Minutes in one game: measured, or null with did-not-play when the player sat it out. */
function minutesOut(minutes: CountValue): AgentValue {
  return minutes.kind === "value"
    ? { value: minutes.value }
    : { value: null, reason: minutes.kind === "didNotPlay" ? "did-not-play" : "unavailable" };
}

/** A player's finished games, oldest first, each with minutes and the line in the league's categories. */
function playerOut(player: LoggedPlayer, categories: readonly LeagueCategory[]) {
  return {
    playerKey: player.playerKey,
    nbaTeam: player.nbaTeam,
    games: player.games
      .filter((game) => game.state.kind === "final")
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((game) => ({
        date: game.date,
        opponent: game.opponent,
        home: game.isHome,
        ...gameOut(game.state),
        minutes: minutesOut(game.minutes),
        stats: lineValues(game.line, categories),
      })),
  };
}

/** `get_player_games`: each listed player's finished games this season, game by game. */
export const getPlayerGamesTool = defineTool({
  name: "get_player_games",
  title: "Get players' games this season",
  description:
    "Each listed player's finished NBA games this season, oldest first, from the season's " +
    "first game to the last one finished: date, opponent, home or away, result and score " +
    "(the player's team first), minutes, and the player's line in the league's categories. " +
    "Use it to see a minutes trend or a hot or cold run; a game the player sat out has " +
    "minutes null with did-not-play. Up to 25 playerKeys a call, from search_players, " +
    "get_roster or get_matchup. Games still to come are in get_nba_schedule. " +
    AGENT_RULES,
  input,
  async run({ leagueKey, playerKeys }, context) {
    const checked = await requireAgentLeague(context, leagueKey);
    const [table, logs] = await Promise.all([
      getLeagueScope(context.storage, context.leagues, checked.leagueKey, "current"),
      getGameLogs(context.dailyStats(), checked.leagueKey, playerKeys),
    ]);
    const categories = table.settings.categories;
    return withSource([table.fetchedAt, logs.fetchedAt], {
      leagueKey: checked.leagueKey,
      categories: categoriesOut(categories),
      players: logs.players.map((player) => playerOut(player, categories)),
    });
  },
});
