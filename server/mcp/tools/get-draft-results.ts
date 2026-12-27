import { leagueKeySchema } from "../../../shared/api/daily-stats-values";
import type { TeamTable } from "../../../shared/domain";
import type { DraftResponse } from "../../../shared/api/daily-stats";
import { getDraft, getPlayerNames } from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { withSource } from "../tool-values";

/** What the agent is told when the league has no picks yet. */
const NOT_STARTED = "This league hasn't drafted yet, so there are no picks.";

type Pick = DraftResponse["picks"][number];

/** Every pick with its team's and player's names; a team Yahoo's standings leave out has a null name. */
function picksOut(picks: readonly Pick[], table: TeamTable, names: ReadonlyMap<string, string>) {
  const teamNames = new Map(table.teams.map((team) => [team.teamKey, team.teamName]));
  return picks.map((pick) => ({
    pick: pick.pick,
    round: pick.round,
    teamKey: pick.teamKey,
    teamName: teamNames.get(pick.teamKey) ?? null,
    playerKey: pick.playerKey,
    playerName: names.get(pick.playerKey) ?? null,
    price: pick.cost,
  }));
}

/** `get_draft_results`: every pick of a league's draft, with its team, player and price. */
export const getDraftResultsTool = defineTool({
  name: "get_draft_results",
  title: "Get a league's draft results and prices",
  description:
    "Every pick of the league's draft in pick order: pick number, round, teamKey and team " +
    "name, playerKey and player name, and price (the auction cost; null in a snake draft, " +
    "where isAuction is false). In an auction the round is only the nomination order. Works " +
    "for any season: for an earlier season's draft, pass that season's leagueKey from " +
    "list_leagues. Before the draft, status is notStarted with no picks. These are the prices " +
    "exactly as Yahoo records them; Pikachu applies no league-specific rules to them. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, any season, for example 466.l.12345"),
  },
  async run(input, context) {
    const { storage, leagues } = context;
    const checked = await requireAgentLeague(context, input.leagueKey);
    const access = context.dailyStats();
    const draft = await getDraft(access, checked.leagueKey);
    if (draft.picks.length === 0) {
      return withSource([draft.fetchedAt], {
        leagueKey: checked.leagueKey,
        status: "notStarted",
        message: NOT_STARTED,
        picks: [],
      });
    }
    const playerKeys = [...new Set(draft.picks.map((pick) => pick.playerKey))];
    // Team names come from the standings only once there are picks, as a league before its draft may have none.
    const [table, named] = await Promise.all([
      getLeagueScope(storage, leagues, checked.leagueKey, "season"),
      getPlayerNames(access, checked.leagueKey, playerKeys),
    ]);
    const names = new Map(named.players.map((player) => [player.playerKey, player.name]));
    return withSource([draft.fetchedAt, table.fetchedAt, named.fetchedAt], {
      leagueKey: checked.leagueKey,
      status: "drafted",
      isAuction: draft.isAuction,
      picks: picksOut(draft.picks, table, names),
    });
  },
});
