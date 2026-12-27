import { leagueKeySchema } from "../../../shared/api/daily-stats-values";
import type { LeagueRules, RosterSlot, TeamMoves } from "../../../shared/domain";
import { getLeagueRules } from "../../services/league-scope-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { categoriesOut, knownSetting, withSource } from "../tool-values";

/** Said beside the waiver code in every answer, since agents read results more than descriptions. */
const YAHOO_CODE_MEANING =
  "Not documented by Yahoo; go by usesFaab, days and each team's waiverPriority";

/** A slot as agents read it; one the app doesn't know says so instead of guessing what fits. */
function slotOut(slot: RosterSlot) {
  const known = slot.kind !== null && slot.fits !== null;
  return {
    position: slot.position,
    count: slot.count,
    kind: slot.kind,
    fits: slot.fits,
    ...(known ? {} : { reason: "unavailable" as const }),
  };
}

/** How many of a cap are used and left; left is null when the league's cap is unknown. */
function usage(used: number, cap: number | null) {
  return { used, cap, left: cap === null ? null : Math.max(cap - used, 0) };
}

function teamOut(team: TeamMoves, rules: LeagueRules) {
  const week = team.addsThisWeek;
  const season = team.addsThisSeason;
  return {
    teamKey: team.teamKey,
    teamName: team.teamName,
    addsThisWeek: knownSetting(
      week === null ? null : { week: week.week, ...usage(week.used, rules.weeklyAddCap) }
    ),
    addsThisSeason: knownSetting(season === null ? null : usage(season, rules.seasonAddCap)),
    tradesThisSeason: knownSetting(team.tradesThisSeason),
    waiverPriority: knownSetting(team.waiverPriority),
    faabLeft: knownSetting(team.faabLeft),
  };
}

/** `get_league_rules`: the league's settings and every team's adds, trades, waiver priority and FAAB. */
export const getLeagueRulesTool = defineTool({
  name: "get_league_rules",
  title: "Get league rules and each team's moves",
  description:
    "The league's settings as Yahoo has them: scoring categories; roster slots in order with " +
    "their count, kind (starting, bench, injured, not-active) and which player positions (PG, " +
    "SG, SF, PF, C) fit each; the season and weekly add caps; waivers (days on waivers, " +
    "whether FAAB is used, and yahooCode, Yahoo's own waiver type code such as FR: Yahoo's " +
    "documentation doesn't say what the codes mean, so don't read a meaning into it; go by " +
    "usesFaab, days and each team's waiver priority); trade deadline; playoff start week and " +
    "number of playoff teams; draft type (auction or snake). Per team: adds used this scoring " +
    "week and this season against the caps, with how many are left; trades this season; " +
    "waiver priority (1 picks first); FAAB left (null when the league has no FAAB). A setting " +
    "Yahoo didn't send is null with a reason, never a guess. Keeper rules are not here: keep " +
    "them in your own notes. The user's team is the teamKey from list_leagues. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
  },
  async run(input, context) {
    const checked = await requireAgentLeague(context, input.leagueKey);
    const rules = await getLeagueRules(context.storage, context.leagues, checked.leagueKey);
    return withSource([rules.fetchedAt], {
      leagueKey: rules.leagueKey,
      categories: categoriesOut(rules.categories),
      rosterSlots: rules.rosterSlots.map(slotOut),
      addCaps: {
        season: knownSetting(rules.seasonAddCap),
        weekly: knownSetting(rules.weeklyAddCap),
      },
      waivers: {
        yahooCode: knownSetting(rules.waivers.type),
        yahooCodeMeaning: YAHOO_CODE_MEANING,
        days: knownSetting(rules.waivers.days),
        usesFaab: knownSetting(rules.waivers.usesFaab),
      },
      tradeDeadline: knownSetting(rules.tradeDeadline),
      playoffs: {
        startWeek: knownSetting(rules.playoffStartWeek),
        teams: knownSetting(rules.playoffTeams),
      },
      draftType: knownSetting(rules.draftType),
      teams: rules.teams.map((team) => teamOut(team, rules)),
    });
  },
});
