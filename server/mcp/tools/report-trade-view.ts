/**
 * How the trade section writes its answer (FAN-238): the trade maths' results
 * with names, each traded player's numbers, and what the trade does to each
 * roster's size. The numbers come from shared/domain/trade-evaluation.ts.
 */
import {
  checked,
  minutesPerGame,
  perGameAverages,
  rankDrops,
  rosterLimit,
  TRADE_RULES,
  type BeforeAfter,
  type LeagueCategory,
  type PeriodTotals,
  type TradeCategory,
  type TradeComparison,
  type TradeEvaluation,
  type TradeOutcome,
  type TradeSide,
} from "../../../shared/domain";
import type { PoolPlayer } from "../player-pool";
import { workedOutFact, yahooFact } from "../report-section";
import { categoryValues, knownSetting } from "../tool-values";
import type { AskedTrade } from "../trade-inputs";
import { isReserve, type RosterEntry } from "./report-actions-lineup";
import { comparedRoster, scalesOf } from "./report-actions-pickups";
import type { TradeRead } from "./report-trade-reads";

/** The two teams of the trade, as results name them. */
type Side = "mine" | "theirs";

/** The status of a number that something missing keeps unknown. */
const NOT_CHECKED = "not-checked";

/** The two comparisons, as results name them. */
type Period = keyof TradeEvaluation;

/** How many of the lowest-scoring players a team over its limit is shown. */
const LIKELY_DROPS = 3;

/** What the view is written from. */
export interface TradeView {
  readonly read: TradeRead;
  readonly trade: AskedTrade;
  readonly evaluation: TradeEvaluation;
  readonly categories: readonly LeagueCategory[];
  readonly teamKeys: Readonly<Record<Side, string>>;
  readonly punts: Readonly<Record<Side, ReadonlySet<string>>>;
}

/** A player's games, minutes and averages over a period; null when it wasn't read. */
function formOut(period: PeriodTotals | undefined, categories: readonly LeagueCategory[]) {
  return period === undefined
    ? { gamesPlayed: null, minutesPerGame: null, averages: categoryValues({}, categories) }
    : {
        gamesPlayed: period.gamesPlayed,
        minutesPerGame: minutesPerGame(period),
        averages: categoryValues(perGameAverages(period, categories), categories),
      };
}

/** A traded player's score for one team, and whether a streamer's game is worth more. */
function scoreFor({ players }: TradeSide, playerKey: string) {
  const row = players.find((player) => player.playerKey === playerKey);
  return {
    score: row?.score ?? null,
    belowStreamer: checked(row?.belowStreamer ?? null, {}).result,
  };
}

/** One traded player: who they are, the price shown back, Yahoo's numbers and what they are worth to each team. */
function playerOut(
  { read, trade, evaluation, categories, teamKeys }: TradeView,
  from: Side,
  { player, slot }: RosterEntry
) {
  const { playerKey } = player;
  const formIn = (period: Period) => formOut(read.rostered[period].get(playerKey), categories);
  const scoresIn = (period: Period) => ({
    mine: scoreFor(evaluation[period].mine, playerKey),
    theirs: scoreFor(evaluation[period].theirs, playerKey),
  });
  const scores = { season: scoresIn("season"), last14: scoresIn("last14") };
  const isScored = [scores.season, scores.last14].every(
    ({ mine, theirs }) => mine.score !== null && theirs.score !== null
  );
  return {
    playerKey,
    name: player.name,
    from: teamKeys[from],
    to: teamKeys[from === "mine" ? "theirs" : "mine"],
    nbaTeam: player.nbaTeam,
    eligiblePositions: player.positions,
    selectedPosition: slot,
    keeperPrice: trade.keeperPrices.get(playerKey) ?? null,
    injury: yahooFact(`${playerKey}.injury`, { tag: player.injuryToday }),
    stats: yahooFact(`${playerKey}.tradeStats`, {
      season: formIn("season"),
      last14: formIn("last14"),
    }),
    scores: workedOutFact(`${playerKey}.tradeScores`, isScored ? "verified" : NOT_CHECKED, scores),
  };
}

/** Every traded player, the user's first, in player-key order so the order asked in changes nothing. */
export function playersOut(view: TradeView) {
  const { read, trade } = view;
  const sent = (from: Side, playerKeys: readonly string[]) =>
    read.rosters[from]
      .filter(({ player }) => playerKeys.includes(player.playerKey))
      .sort((a, b) => (a.player.playerKey < b.player.playerKey ? -1 : 1))
      .map((entry) => playerOut(view, from, entry));
  return [...sent("mine", trade.give), ...sent("theirs", trade.get)];
}

function withChange({ before, after }: BeforeAfter) {
  return { before, after, change: before === null || after === null ? null : after - before };
}

function categoryOut({ counted, weeklyChange, seasonValue, ...row }: TradeCategory) {
  return {
    counted,
    weeklyChange,
    seasonValue,
    rivalsBeaten: withChange(row.rivalsBeaten),
    ...(row.unknown === null ? {} : { unknown: row.unknown }),
  };
}

function outcomeOut({ streamersPerSpot, categories, rivalsBeaten }: TradeOutcome) {
  return {
    streamersPerSpot,
    rivalsBeaten: withChange(rivalsBeaten),
    categories: Object.fromEntries(categories.map((row) => [row.statId, categoryOut(row)])),
  };
}

/** One team's results in one comparison: an estimate, since it assumes players keep up their averages. */
function sideOut({ teamKey, streamerScore, outcomes }: TradeSide, period: Period) {
  const isKnown = outcomes.every(({ rivalsBeaten }) => rivalsBeaten.after !== null);
  return workedOutFact(`${teamKey}.trade.${period}`, isKnown ? "estimate" : NOT_CHECKED, {
    teamKey,
    streamerScore,
    outcomes: outcomes.map(outcomeOut),
  });
}

/** The available players one streamer averages, with their numbers over the same period. */
function streamersOut(
  { read, categories }: TradeView,
  { streamers }: TradeComparison,
  period: Period
) {
  const pool = new Map<string, PoolPlayer>(
    read.available.pool.players.map((row) => [row.player.playerKey, row])
  );
  return streamers.map((playerKey) => {
    const row = pool.get(playerKey);
    return {
      playerKey,
      name: row?.player.name ?? null,
      nbaTeam: row?.player.nbaTeam ?? null,
      owner: row?.ownership ?? null,
      ...formOut(read.available.periods[period].get(playerKey), categories),
    };
  });
}

/** One of the two comparisons, for both teams. */
export function comparisonOut(view: TradeView, period: Period) {
  const comparison = view.evaluation[period];
  return {
    streamers: streamersOut(view, comparison, period),
    mine: sideOut(comparison.mine, period),
    theirs: sideOut(comparison.theirs, period),
  };
}

/** The players who would take up a roster spot after the trade: received ones do, whatever slot they hold now. */
function rosterAfter({ read, trade }: TradeView, side: Side): RosterEntry[] {
  const other = side === "mine" ? "theirs" : "mine";
  const [sent, received] = side === "mine" ? [trade.give, trade.get] : [trade.get, trade.give];
  return [
    ...read.rosters[side].filter(
      ({ player, slot }) => !sent.includes(player.playerKey) && !isReserve(read, slot)
    ),
    ...read.rosters[other].filter(({ player }) => received.includes(player.playerKey)),
  ];
}

/** Whether a team would be over its roster limit, and its weakest players when it would be. */
export function rosterSpotsOut(view: TradeView, side: Side) {
  const { read, categories, punts, teamKeys } = view;
  const roster = rosterAfter(view, side);
  const limit = rosterLimit(read.rules.rosterSlots);
  const overBy = limit === null ? null : Math.max(roster.length - limit, 0);
  const players = comparedRoster(
    { read, punts: punts[side], scales: scalesOf(read, categories) },
    roster
  );
  const drops = overBy ? rankDrops([...players.values()]).ranked.slice(0, LIKELY_DROPS) : [];
  return workedOutFact(
    `${teamKeys[side]}.rosterSpots`,
    overBy === null ? NOT_CHECKED : "verified",
    {
      limit,
      playersAfter: roster.length,
      overBy,
      likelyDrops: drops.map(({ playerKey, strength, basis }) => ({
        playerKey,
        name: players.get(playerKey)?.name ?? null,
        strength,
        basis,
      })),
    }
  );
}

/** The last day trades are allowed, and whether it has passed. */
export function deadlineOut({ read }: TradeView, leagueKey: string) {
  const { tradeDeadline } = read.rules;
  return yahooFact(`${leagueKey}.tradeDeadline`, {
    lastDay: knownSetting(tradeDeadline),
    passed: tradeDeadline === null ? null : read.today > tradeDeadline,
  });
}

/** What was read to pick the streamers and scale the scores, said plainly when it isn't everything. */
export function poolOut({ read }: TradeView, leagueKey: string) {
  const { pool } = read.available;
  return yahooFact(`${leagueKey}.pool`, {
    playersRead: pool.players.length,
    complete: pool.complete,
    ...(pool.complete
      ? {}
      : {
          warning:
            "The available players weren't read to the end: better streamers may be missing here",
        }),
    ...(read.rostered.complete
      ? {}
      : { rosteredWarning: "Not every rostered player was read to measure the scores" }),
  });
}

/** The fixed numbers the comparison used; no input changes them. */
export const METHOD_OUT = {
  gamesPerWeekHeld: TRADE_RULES.heldGamesPerWeek,
  streamersPerFreeSpot: TRADE_RULES.streamersPerSpot,
  oneStreamer: `The average game of the ${TRADE_RULES.streamerPlayers} best available players with no injury tag`,
};
