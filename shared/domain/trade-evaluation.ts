/**
 * The trade maths (FAN-237): what a trade changes in every league category,
 * for both teams, and how many rivals each team beats before and after. It
 * gives numbers, never a verdict. An uneven trade is never a plain sum: the
 * side with fewer players also gets what streamers would do in its free spots.
 */
import { weeklyAllPlay, type AllPlayTable } from "./all-play";
import { categoryParts, categoryTotals, partsOfAll, type StatTotals } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import { rankStreams, scoringPool, type PlayerPeriod, type ScoringPool } from "./pickup-ranking";
import { addTotals } from "./projected-totals";
import { known, type Condition } from "./report-check";
import { REPORT_CUTOFFS } from "./report-cutoffs";
import { statOf } from "./stat-value";
import type { LeagueCategory } from "./team-table";

/** The fixed numbers of the approved method (FAN-231). */
export const TRADE_RULES = {
  /** Games a week a held player counts for. */
  heldGamesPerWeek: 3,
  /**
   * How many streamers a free roster spot counts as: the usual case, where it
   * shares the week's adds with another spot, and a spot that gets all 4 adds.
   */
  streamersPerSpot: [1.2, 2.1],
  /** One streamer is the average game of this many of the best available players. */
  streamerPlayers: 3,
} as const;

/** One of the two teams in the trade. */
export interface TradeTeam {
  readonly teamKey: string;
  /** Stat ids of the categories this team punts; empty when it isn't known to punt any. */
  readonly punts: ReadonlySet<string>;
}

/** The trade, from the user's side. */
export interface Trade {
  readonly mine: TradeTeam;
  readonly theirs: TradeTeam;
  /** Player keys the user's team gives up. */
  readonly give: readonly string[];
  /** Player keys the user's team receives. */
  readonly get: readonly string[];
}

/** A team's season totals of the stats behind the categories; makes and attempts, not percentages. */
export interface TeamStatTotals {
  readonly teamKey: string;
  readonly totals: StatTotals;
}

/** The league the trade is in. */
export interface TradeLeague {
  readonly categories: readonly LeagueCategory[];
  /** Every team in the league, both trading teams included. */
  readonly teams: readonly TeamStatTotals[];
  /** Calendar days of the season so far: scoring weeks can last two weeks, so they aren't counted. */
  readonly daysPlayed: number;
}

/** The players' totals over one period. */
export interface TradePeriod {
  /** Every rostered player in the league, the traded ones included. */
  readonly rostered: readonly PlayerPeriod[];
  /** The healthy players who can be picked up. */
  readonly available: readonly PlayerPeriod[];
}

/** A number before and after the trade; null when unknown. */
export interface BeforeAfter {
  readonly before: number | null;
  readonly after: number | null;
}

/** Why a category has an unknown number. */
export type TradeUnknownReason =
  | "category-not-supported"
  | "no-streamer"
  | "player-stats-unknown"
  | "team-value-unknown"
  | "rival-value-unknown";

/** What the trade does to one team in one category. */
export interface TradeCategory {
  readonly statId: string;
  /** False when the team punts it or the app can't build it; it is then left out of the totals. */
  readonly counted: boolean;
  /** The change a week in each stat behind the category, such as makes and attempts. */
  readonly weeklyChange: StatTotals;
  /** The team's season value now, and with the change for the weeks played so far. */
  readonly seasonValue: BeforeAfter;
  /** Rivals beaten in the category, a tie counting as half. */
  readonly rivalsBeaten: BeforeAfter;
  /** Why a number above is null, with the players behind it; null when all are known. */
  readonly unknown: {
    readonly reason: TradeUnknownReason;
    readonly playerKeys: readonly string[];
  } | null;
}

/** The trade's result at one number of streamers per free roster spot. */
export interface TradeOutcome {
  /** Null for an even trade, which has no free spot. */
  readonly streamersPerSpot: number | null;
  /** Every league category, in the league's order. */
  readonly categories: readonly TradeCategory[];
  /** Rivals beaten, added up over the counted categories; null when one of them is unknown. */
  readonly rivalsBeaten: BeforeAfter;
}

/** A traded player's score for one team. */
export interface TradedPlayerScore {
  readonly playerKey: string;
  /** What one of their games adds in the categories the team doesn't punt; null when unknown. */
  readonly score: number | null;
  /** Whether that is less than one streamer's game; null when either is unknown. */
  readonly belowStreamer: Condition;
}

/** The trade for one team. */
export interface TradeSide {
  readonly teamKey: string;
  /** One streamer's score with this team's punts; null without streamers. */
  readonly streamerScore: number | null;
  /** Every traded player, by player key. */
  readonly players: readonly TradedPlayerScore[];
  /** One result for an even trade; one per `streamersPerSpot` value for an uneven one. */
  readonly outcomes: readonly TradeOutcome[];
}

/** The trade over one period of player stats. */
export interface TradeComparison {
  /** The players one streamer averages, best first: up to 3, fewer when fewer qualify. */
  readonly streamers: readonly string[];
  readonly mine: TradeSide;
  readonly theirs: TradeSide;
}

/** The two comparisons, never blended. */
export interface TradeEvaluation {
  readonly season: TradeComparison;
  readonly last14: TradeComparison;
}

/** A traded player, whose stats may not be known. */
interface TradedPlayer {
  readonly playerKey: string;
  readonly period: PeriodTotals | null;
}

/** The players a comparison is made from. */
interface TradePlayers {
  readonly give: readonly TradedPlayer[];
  readonly get: readonly TradedPlayer[];
  readonly streamers: readonly PlayerPeriod[];
}

const NO_PUNTS: ReadonlySet<string> = new Set();

/** Rounded here so float noise can't make or break a tie. */
const DECIMALS = 9;

function rounded(value: number): number {
  // Adding 0 turns -0 into 0.
  return Number(value.toFixed(DECIMALS)) + 0;
}

/** The sum; null when any value is unknown. */
function sumKnown(values: readonly (number | null)[]): number | null {
  return values.reduce<number | null>(
    (sum, value) => (sum === null || value === null ? null : sum + value),
    0
  );
}

function perGame({ period }: TradedPlayer, statId: string): number | null {
  if (period === null || period.gamesPlayed === 0) {
    return null;
  }
  const value = statOf(period.line, statId);
  return value.kind === "value" ? value.value / period.gamesPlayed : null;
}

/** What one of each player's games adds up to. */
function oneGameEach(players: readonly TradedPlayer[], statId: string): number | null {
  return sumKnown(players.map((player) => perGame(player, statId)));
}

/**
 * The user's team's change in one stat a week. The free spots are the user's
 * when they give more players than they get, and the other team's when they
 * get more, so the streamers count for one team and against the other.
 */
function weeklyStatChange(
  { give, get, streamers }: TradePlayers,
  streamersPerSpot: number | null,
  statId: string
): number | null {
  const gained = oneGameEach(get, statId);
  const lost = oneGameEach(give, statId);
  if (gained === null || lost === null) {
    return null;
  }
  if (streamersPerSpot === null) {
    return rounded(TRADE_RULES.heldGamesPerWeek * (gained - lost));
  }
  const streamed = streamers.length === 0 ? null : oneGameEach(streamers, statId);
  if (streamed === null) {
    return null;
  }
  const freeSpots = give.length - get.length;
  const filled = freeSpots * streamersPerSpot * (streamed / streamers.length);
  return rounded(TRADE_RULES.heldGamesPerWeek * (gained - lost + filled));
}

function scaled(totals: StatTotals, factor: number): StatTotals {
  return Object.fromEntries(
    Object.entries(totals).map(([statId, value]) => [
      statId,
      value === null ? null : rounded(value * factor),
    ])
  );
}

/** Each player's one-game score, counting every category that isn't punted, best first. */
function oneGameRanking(
  pool: ScoringPool,
  players: readonly PlayerPeriod[],
  punts: ReadonlySet<string>
) {
  // One game each, with every category in play, makes the stream score a single game's.
  return rankStreams(pool, players, punts, {
    categoriesInPlay: new Set(pool.categories.map(({ statId }) => statId)),
    openSlotGames: new Map(players.map(({ playerKey }) => [playerKey, 1])),
  }).ranked;
}

/**
 * The best available players with enough games to judge. Every category counts
 * here, whoever punts what, because both teams' results use the same streamers.
 */
function bestStreamers(
  pool: ScoringPool,
  available: readonly PlayerPeriod[],
  minGames: number
): PlayerPeriod[] {
  const eligible = available.filter(({ period }) => period.gamesPlayed >= minGames);
  const byKey = new Map(eligible.map((player) => [player.playerKey, player]));
  return oneGameRanking(pool, eligible, NO_PUNTS)
    .slice(0, TRADE_RULES.streamerPlayers)
    .flatMap(({ playerKey }) => byKey.get(playerKey) ?? []);
}

/** The league's teams with everything needed to count rivals beaten. */
interface Standing {
  readonly values: ReadonlyMap<string, ReturnType<typeof categoryTotals>>;
  readonly allPlay: AllPlayTable;
}

function standingOf(
  categories: readonly LeagueCategory[],
  teams: readonly TeamStatTotals[]
): Standing {
  const rows = teams.map(({ teamKey, totals }) => ({
    teamKey,
    values: categoryTotals(totals, categories),
  }));
  return {
    values: new Map(rows.map(({ teamKey, values }) => [teamKey, values])),
    allPlay: weeklyAllPlay(categories, rows),
  };
}

/** Rivals beaten in a category; null unless the team has a result against every one of them. */
function rivalsBeaten({ values, allPlay }: Standing, teamKey: string, statId: string) {
  const record = allPlay[teamKey]?.byCategory[statId];
  if (record === undefined) {
    return null;
  }
  const { wins, losses, ties } = record;
  return wins + losses + ties === values.size - 1 ? wins + ties / 2 : null;
}

/** Everything one outcome is read from. */
interface OutcomeInput {
  readonly categories: readonly LeagueCategory[];
  readonly players: TradePlayers;
  readonly streamersPerSpot: number | null;
  readonly before: Standing;
  readonly after: Standing;
  /** The team's own change a week. */
  readonly weekly: StatTotals;
}

/** Why a category's numbers aren't all known, the first cause that applies. */
function whyUnknown(
  { players, streamersPerSpot }: OutcomeInput,
  category: LeagueCategory,
  seasonValue: BeforeAfter
): TradeCategory["unknown"] {
  if (category.makeup.kind === "unavailable") {
    return { reason: "category-not-supported", playerKeys: [] };
  }
  const uneven = streamersPerSpot !== null;
  const counted = [...players.give, ...players.get, ...(uneven ? players.streamers : [])];
  const missing = counted.filter((player) =>
    categoryParts(category).some((statId) => perGame(player, statId) === null)
  );
  if (missing.length > 0) {
    return {
      reason: "player-stats-unknown",
      playerKeys: missing.map(({ playerKey }) => playerKey),
    };
  }
  if (uneven && players.streamers.length === 0) {
    return { reason: "no-streamer", playerKeys: [] };
  }
  const ownKnown = seasonValue.before !== null && seasonValue.after !== null;
  return { reason: ownKnown ? "rival-value-unknown" : "team-value-unknown", playerKeys: [] };
}

function categoryOutcome(
  input: OutcomeInput,
  { teamKey, punts }: TradeTeam,
  category: LeagueCategory
): TradeCategory {
  const { statId } = category;
  const { before, after, weekly } = input;
  const seasonValue = {
    before: before.values.get(teamKey)?.[statId] ?? null,
    after: after.values.get(teamKey)?.[statId] ?? null,
  };
  const beaten = {
    before: rivalsBeaten(before, teamKey, statId),
    after: rivalsBeaten(after, teamKey, statId),
  };
  return {
    statId,
    counted: category.makeup.kind !== "unavailable" && !punts.has(statId),
    weeklyChange: Object.fromEntries(categoryParts(category).map((id) => [id, weekly[id] ?? null])),
    seasonValue,
    rivalsBeaten: beaten,
    unknown:
      beaten.before === null || beaten.after === null
        ? whyUnknown(input, category, seasonValue)
        : null,
  };
}

function outcomeOf(input: OutcomeInput, team: TradeTeam): TradeOutcome {
  const categories = input.categories.map((category) => categoryOutcome(input, team, category));
  const counted = categories.filter((category) => category.counted);
  const total = (when: keyof BeforeAfter) =>
    counted.length === 0 ? null : sumKnown(counted.map((row) => row.rivalsBeaten[when]));
  return {
    streamersPerSpot: input.streamersPerSpot,
    categories,
    rivalsBeaten: { before: total("before"), after: total("after") },
  };
}

/** Both teams' outcomes at one number of streamers per free spot: one change, seen from each side. */
function outcomesAt(
  { mine, theirs }: Trade,
  { categories, teams, daysPlayed }: TradeLeague,
  players: TradePlayers,
  streamersPerSpot: number | null
): { mine: TradeOutcome; theirs: TradeOutcome } {
  const myChange: StatTotals = Object.fromEntries(
    partsOfAll(categories).map((statId) => [
      statId,
      weeklyStatChange(players, streamersPerSpot, statId),
    ])
  );
  const changes = new Map([
    [mine.teamKey, myChange],
    [theirs.teamKey, scaled(myChange, -1)],
  ]);
  // The trade moves both teams, so each one's rivals include the other as it would then be.
  const traded = teams.map(({ teamKey, totals }) => {
    const change = changes.get(teamKey);
    return {
      teamKey,
      totals:
        change === undefined
          ? totals
          : scaled(addTotals(totals, scaled(change, daysPlayed / 7)), 1),
    };
  });
  const shared = {
    categories,
    players,
    streamersPerSpot,
    before: standingOf(categories, teams),
    after: standingOf(categories, traded),
  };
  const outcomeFor = (team: TradeTeam) =>
    outcomeOf({ ...shared, weekly: changes.get(team.teamKey) ?? {} }, team);
  return { mine: outcomeFor(mine), theirs: outcomeFor(theirs) };
}

/** The traded players' and the streamer's one-game scores with one team's punts. */
function scoresFor(
  pool: ScoringPool,
  { give, get, streamers }: TradePlayers,
  punts: ReadonlySet<string>
): Pick<TradeSide, "streamerScore" | "players"> {
  const traded = [...give, ...get].sort((a, b) => (a.playerKey < b.playerKey ? -1 : 1));
  const withStats = [...traded, ...streamers].flatMap(({ playerKey, period }) =>
    period === null ? [] : [{ playerKey, period }]
  );
  const scores = new Map(
    oneGameRanking(pool, withStats, punts).map(({ playerKey, score }) => [playerKey, score])
  );
  const scoreOf = ({ playerKey }: TradedPlayer) => scores.get(playerKey) ?? null;
  const total = streamers.length === 0 ? null : sumKnown(streamers.map(scoreOf));
  const streamerScore = total === null ? null : rounded(total / streamers.length);
  return {
    streamerScore,
    players: traded.map((player) => ({
      playerKey: player.playerKey,
      score: scoreOf(player),
      belowStreamer: known(scoreOf(player), streamerScore, (score, streamer) => score < streamer),
    })),
  };
}

function comparisonOf(
  trade: Trade,
  league: TradeLeague,
  { rostered, available }: TradePeriod,
  streamerMinGames: number
): TradeComparison {
  const pool = scoringPool(league.categories, rostered);
  const periods = new Map(rostered.map(({ playerKey, period }) => [playerKey, period]));
  // A fixed order keeps float sums the same however the players are listed.
  const tradedPlayers = (playerKeys: readonly string[]) =>
    [...playerKeys]
      .sort()
      .map((playerKey) => ({ playerKey, period: periods.get(playerKey) ?? null }));
  const players: TradePlayers = {
    give: tradedPlayers(trade.give),
    get: tradedPlayers(trade.get),
    streamers: bestStreamers(pool, available, streamerMinGames),
  };
  const isEven = trade.give.length === trade.get.length;
  const outcomes = (isEven ? [null] : TRADE_RULES.streamersPerSpot).map((streamersPerSpot) =>
    outcomesAt(trade, league, players, streamersPerSpot)
  );
  const sideOf = (side: "mine" | "theirs"): TradeSide => ({
    teamKey: trade[side].teamKey,
    ...scoresFor(pool, players, trade[side].punts),
    outcomes: outcomes.map((outcome) => outcome[side]),
  });
  return {
    streamers: players.streamers.map(({ playerKey }) => playerKey),
    mine: sideOf("mine"),
    theirs: sideOf("theirs"),
  };
}

/**
 * Compares the trade twice, on season averages and on the last 14 days, each
 * with its own streamers. Both changes are added to the same season totals.
 * A streamer needs as many games as the report asks of a pickup, or of recent
 * form, so one big night can't stand in for a roster spot.
 */
export function evaluateTrade(
  trade: Trade,
  league: TradeLeague,
  periods: { readonly season: TradePeriod; readonly last14: TradePeriod }
): TradeEvaluation {
  return {
    season: comparisonOf(trade, league, periods.season, REPORT_CUTOFFS.pickupMinGames),
    last14: comparisonOf(trade, league, periods.last14, REPORT_CUTOFFS.recentMinGames),
  };
}
