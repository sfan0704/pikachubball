import { getLeagueScope } from "../../services/league-scope-service";
import { listCheckedLeagues } from "../../services/leagues-service";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { categoriesOut, withSource } from "../tool-values";

/** `list_leagues`: the user's leagues and teams, with each running league's categories. */
export const listLeaguesTool = defineTool({
  name: "list_leagues",
  title: "List my leagues",
  description:
    "The user's Yahoo Fantasy basketball leagues in every season: leagueKey, name, season, " +
    "status (preseason, active, finished), the user's teamKey and team name, and the scoring " +
    "categories of each league not yet finished. Call this first: every other tool takes a " +
    "leagueKey from here. A league joined since the user last opened Pikachu appears once " +
    "they open it. " +
    AGENT_RULES,
  input: {},
  async run(_input, { storage, leagues, clock }) {
    const discovered = await listCheckedLeagues(storage, leagues);
    const tables = await Promise.all(
      discovered.map((league) =>
        league.status === "finished"
          ? null
          : getLeagueScope(storage, leagues, league.leagueKey, "season")
      )
    );
    const fetchedAt = new Date(clock.now()).toISOString();
    return withSource([fetchedAt, ...tables.flatMap((table) => (table ? [table.fetchedAt] : []))], {
      leagues: discovered.map((league, index) => {
        const table = tables[index];
        const team = table?.teams.find((row) => row.teamKey === league.teamKey);
        return {
          leagueKey: league.leagueKey,
          name: league.name,
          season: league.season,
          status: league.status,
          teamKey: league.teamKey,
          teamName: team?.teamName ?? null,
          categories: table ? categoriesOut(table.settings.categories) : null,
        };
      }),
    });
  },
});
