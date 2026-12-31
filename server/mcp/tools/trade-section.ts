/**
 * The numbers behind `evaluate_trade` (FAN-238): what a proposed trade changes in every
 * category for both teams. It checks the trade, reads the teams and players,
 * runs the trade maths and returns the numbers; it never says what to do.
 */
import {
  evaluateTrade,
  type PeriodTotals,
  type PlayerPeriod,
  type TeamStatTotals,
  type TradePeriod,
} from "../../../shared/domain";
import type { ToolContext } from "../agent-tool";
import { puntedCategories, puntsOut } from "../punted-categories";
import type { ReportRequest, ReportSection, SectionResult } from "../report-section";
import type { AskedTrade } from "../trade-inputs";
import type { RosterEntry } from "./report-actions-lineup";
import type { PlayerPeriods } from "./report-actions-reads";
import { readTrade, type TradeRead } from "./trade-reads";
import {
  comparisonOut,
  deadlineOut,
  METHOD_OUT,
  playersOut,
  poolOut,
  rosterSpotsOut,
  type TradeView,
} from "./trade-view";

/** The available players with no injury tag today: the only ones who can stand in as a streamer. */
function healthyKeys({ available }: TradeRead): Set<string> {
  return new Set(
    available.pool.players
      .filter(({ player }) => player.injuryToday === null)
      .map(({ player }) => player.playerKey)
  );
}

/** One period's players, as the trade maths takes them. */
function tradePeriod(read: TradeRead, period: "season" | "last14"): TradePeriod {
  const healthy = healthyKeys(read);
  const listed = (periods: ReadonlyMap<string, PeriodTotals>): PlayerPeriod[] =>
    [...periods].map(([playerKey, totals]) => ({ playerKey, period: totals }));
  return {
    rostered: listed(read.rostered[period]),
    available: listed(read.available.periods[period]).filter(({ playerKey }) =>
      healthy.has(playerKey)
    ),
  };
}

/** Every team's season totals, makes and attempts rather than percentages. */
function teamTotals({ season }: TradeRead): TeamStatTotals[] {
  return season.teams.map(({ teamKey, statTotals }) => ({ teamKey, totals: statTotals }));
}

function teamName({ season }: TradeRead, teamKey: string) {
  const team = season.teams.find((row) => row.teamKey === teamKey);
  return { teamKey, teamName: team?.teamName ?? null };
}

/** The Yahoo data behind the numbers, for the fingerprint: the trade itself, its punts and its prices are not data. */
function dataOf(read: TradeRead) {
  const roster = (players: readonly RosterEntry[]) =>
    Object.fromEntries(
      players.map(({ player, slot }) => [player.playerKey, [slot, player.injuryToday]])
    );
  const periods = ({ season, last14 }: PlayerPeriods) => [
    Object.fromEntries(season),
    Object.fromEntries(last14),
  ];
  return {
    daysPlayed: read.daysPlayed,
    teams: Object.fromEntries(read.season.teams.map((team) => [team.teamKey, team.statTotals])),
    rosterSlots: read.rules.rosterSlots,
    tradeDeadline: read.rules.tradeDeadline,
    rosters: [roster(read.rosters.mine), roster(read.rosters.theirs)],
    available: Object.fromEntries(
      read.available.pool.players.map(({ player, ownership }) => [
        player.playerKey,
        [ownership, player.injuryToday === null],
      ])
    ),
    complete: [read.available.pool.complete, read.rostered.complete],
    totals: [periods(read.available.periods), periods(read.rostered)],
  };
}

/** Both teams' change in every category, the traded players, and what the numbers leave out. */
async function tradeNumbers(
  trade: AskedTrade,
  request: ReportRequest,
  context: ToolContext
): Promise<SectionResult> {
  const { leagueKey, teamKey, punts, table } = request;
  const { categories } = table.settings;
  const theirPunts = puntedCategories(trade.theirPunts ?? "none", categories);
  const read = await readTrade(context, request, trade);
  const theirs = {
    teamKey: trade.otherTeamKey,
    punts: new Set(theirPunts.map(({ statId }) => statId)),
  };
  const evaluation = evaluateTrade(
    { mine: { teamKey, punts }, theirs, give: trade.give, get: trade.get },
    { categories, teams: teamTotals(read), daysPlayed: read.daysPlayed },
    { season: tradePeriod(read, "season"), last14: tradePeriod(read, "last14") }
  );
  const view: TradeView = {
    read,
    trade,
    evaluation,
    categories,
    teamKeys: { mine: teamKey, theirs: trade.otherTeamKey },
    punts: { mine: punts, theirs: theirs.punts },
  };
  return {
    fetchedAt: read.fetchedAt,
    data: dataOf(read),
    body: {
      today: read.today,
      teams: {
        mine: teamName(read, teamKey),
        theirs: teamName(read, trade.otherTeamKey),
      },
      theirPunts: trade.theirPunts === undefined ? "not-given" : puntsOut(theirPunts),
      rivals: read.season.teams.length - 1,
      method: METHOD_OUT,
      tradeDeadline: deadlineOut(view, leagueKey),
      players: playersOut(view),
      season: comparisonOut(view, "season"),
      last14: comparisonOut(view, "last14"),
      rosterSpots: { mine: rosterSpotsOut(view, "mine"), theirs: rosterSpotsOut(view, "theirs") },
      pool: poolOut(view, leagueKey),
    },
  };
}

/** The section that evaluates this trade. */
export const tradeSection =
  (trade: AskedTrade): ReportSection =>
  (request, context) =>
    tradeNumbers(trade, request, context);
