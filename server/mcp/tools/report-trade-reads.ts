/**
 * What the report's trade section reads (FAN-238): the season table and rules,
 * both teams' rosters today, and the same player totals and pool of available
 * players as the actions section. The trade is checked against the rosters
 * before the larger reads, so a wrong player is refused quickly.
 */
import { AppError, ValidationError } from "../../../shared/api/errors";
import { datesFrom, type TeamTable } from "../../../shared/domain";
import { getTeamDay } from "../../services/daily-stats-service";
import { getLeagueRules, getLeagueScope } from "../../services/league-scope-service";
import type { ToolContext } from "../agent-tool";
import type { ReportRequest } from "../report-section";
import type { AskedTrade } from "../trade-inputs";
import type { RosterEntry } from "./report-actions-lineup";
import { readAvailable, readRostered } from "./report-actions-reads";

/** Refuses a trade with a team that isn't another team of this league. */
function checkOtherTeam({ teams }: TeamTable, teamKey: string, otherTeamKey: string): void {
  if (otherTeamKey === teamKey) {
    throw new ValidationError("otherTeamKey is the user's own team; name the team they trade with");
  }
  if (!teams.some((team) => team.teamKey === otherTeamKey)) {
    throw new ValidationError(
      `${otherTeamKey} isn't a team of this league; get_standings lists them`
    );
  }
}

/** Refuses players who aren't on the team that would send them today. */
function checkOnRoster(
  playerKeys: readonly string[],
  roster: readonly RosterEntry[],
  { input, teamKey }: { input: "give" | "get"; teamKey: string }
): void {
  const held = new Set(roster.map(({ player }) => player.playerKey));
  const missing = playerKeys.filter((playerKey) => !held.has(playerKey));
  if (missing.length > 0) {
    throw new ValidationError(
      `${missing.join(", ")} in ${input} isn't on ${teamKey} today; get_roster lists its players`
    );
  }
}

/** Calendar days of the season up to the report's day, which the season totals run to. */
function daysPlayed({ seasonStart, reportDate }: ReportRequest): number {
  if (seasonStart === null) {
    throw new AppError("YAHOO_UNAVAILABLE", "Yahoo didn't date the league's first week");
  }
  return datesFrom(seasonStart, reportDate).length;
}

/** Everything the trade section reads; the trade is refused when a player isn't on the named team. */
export async function readTrade(
  { storage, leagues, dailyStats, today: todayOf }: ToolContext,
  request: ReportRequest,
  trade: AskedTrade
) {
  const { leagueKey, teamKey } = request;
  const { otherTeamKey } = trade;
  const access = dailyStats();
  const today = todayOf();
  const days = daysPlayed(request);
  const [season, rules] = await Promise.all([
    getLeagueScope(storage, leagues, leagueKey, "season"),
    getLeagueRules(storage, leagues, leagueKey),
  ]);
  checkOtherTeam(season, teamKey, otherTeamKey);
  const [mine, theirs] = await Promise.all(
    [teamKey, otherTeamKey].map((team) => getTeamDay(access, leagueKey, team, today))
  );
  checkOnRoster(trade.give, mine.players, { input: "give", teamKey });
  checkOnRoster(trade.get, theirs.players, { input: "get", teamKey: otherTeamKey });
  const [rostered, available] = await Promise.all([
    readRostered(access, request),
    readAvailable(access, request),
  ]);
  return {
    today,
    daysPlayed: days,
    season,
    rules,
    rosters: { mine: mine.players, theirs: theirs.players },
    rostered,
    available,
    fetchedAt: [
      season.fetchedAt,
      rules.fetchedAt,
      mine.fetchedAt,
      theirs.fetchedAt,
      ...rostered.fetchedAt,
      ...available.periods.fetchedAt,
    ],
  };
}

/** Everything the trade section reads. */
export type TradeRead = Awaited<ReturnType<typeof readTrade>>;
