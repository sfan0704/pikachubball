/**
 * The pickup ranking (FAN-225): one score per league category for each player,
 * measured on the league's rostered players, and two separate rankings built
 * from it. Holds say who is worth keeping whatever this week looks like;
 * streams say who adds most to this week from the lineup slots still open.
 */
import { categoryEntry, type RatioParts } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import { competitionRanks } from "./fantasy-rules";
import type { LeagueCategory } from "./team-table";

/** One player's totals over the period being judged; use the same period for every player. */
export interface PlayerPeriod {
  readonly playerKey: string;
  readonly period: PeriodTotals;
}

/** How rostered players do in one category, per game, already oriented so that more is better. */
export interface CategoryScale {
  /** The rostered players' summed top over summed bottom; null for a counting category. */
  readonly rosteredRatio: number | null;
  readonly mean: number;
  /** The standard deviation, always above 0. */
  readonly spread: number;
}

/** The league's categories, each with its scale; null where rostered players give none. */
export interface ScoringPool {
  readonly categories: readonly LeagueCategory[];
  readonly scales: Readonly<Record<string, CategoryScale | null>>;
}

/** A score per category, keyed by stat id; null where it can't be known. */
export type CategoryScores = Readonly<Record<string, number | null>>;

/** A player's place in a ranking. Tied scores share a rank and are listed by player key. */
export interface RankedPlayer {
  readonly playerKey: string;
  readonly rank: number;
  readonly score: number;
  /** Every league category's score, including punts and others the total leaves out. */
  readonly categoryScores: CategoryScores;
}

/** A player in the streaming ranking, whose score is one game's score times games. */
export interface RankedStream extends RankedPlayer {
  /** Games this week that fit an open lineup slot. */
  readonly games: number;
}

/** Why a player has no place in a ranking. */
export type UnrankedReason =
  "no-games-played" | "missing-categories" | "open-slot-games-unknown" | "no-open-slot-game";

/** A player left out of a ranking, never given a zero instead. */
export interface UnrankedPlayer {
  readonly playerKey: string;
  readonly reason: UnrankedReason;
  /** The counted categories the player has no value in, by stat id. */
  readonly missingCategories: readonly string[];
}

/** One ranking, best first, with what it counted and whom it left out. */
export interface PickupRanking<Row extends RankedPlayer> {
  readonly ranked: readonly Row[];
  readonly unranked: readonly UnrankedPlayer[];
  /** The stat ids that make up the score; with none, nobody is ranked. */
  readonly countedCategories: readonly string[];
  /** Categories no player can be scored in, because rostered players give no scale. */
  readonly unscoredCategories: readonly string[];
}

/** What streaming needs to know about this week. */
export interface StreamingWeek {
  /**
   * Stat ids of the categories either team can still take. A category that
   * couldn't be checked belongs here too: unknown doesn't mean decided.
   */
  readonly categoriesInPlay: ReadonlySet<string>;
  /** Each player's games that fit an open lineup slot; a player not listed is unknown. */
  readonly openSlotGames: ReadonlyMap<string, number>;
}

/** Scores are rounded here so float noise can't separate equal players. */
const SCORE_DECIMALS = 9;

/** A score without float noise, and never -0. */
export function roundScore(score: number): number {
  // Adding 0 turns -0 into 0.
  return Number(score.toFixed(SCORE_DECIMALS)) + 0;
}

/** Sorts the best score first and unknown ones last; equal scores go by key, so an order never varies. */
export function bestFirst<Row>(
  scoreOf: (row: Row) => number | null,
  keyOf: (row: Row) => string
): (a: Row, b: Row) => number {
  return (a, b) => {
    const [x, y] = [scoreOf(a) ?? -Infinity, scoreOf(b) ?? -Infinity];
    if (x !== y) {
      return x > y ? -1 : 1;
    }
    return keyOf(a) < keyOf(b) ? -1 : 1;
  };
}

function byPlayerKey(a: { playerKey: string }, b: { playerKey: string }): number {
  if (a.playerKey === b.playerKey) {
    return 0;
  }
  return a.playerKey < b.playerKey ? -1 : 1;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * What a player adds to a category per game, more being better. A counting
 * stat is its average. A ratio is the makes above what rostered players would
 * make on the same attempts, so it weighs by attempts, and no attempts is a
 * true 0: it moves nothing. Null when unknown or without a game played.
 */
function perGameEffect(
  { gamesPlayed, line }: PeriodTotals,
  category: LeagueCategory,
  rosteredRatio: number | null
): number | null {
  const entry = categoryEntry(line, category);
  if (gamesPlayed === 0 || entry.kind !== "value") {
    return null;
  }
  const total =
    entry.parts !== null && rosteredRatio !== null
      ? entry.parts.top - rosteredRatio * entry.parts.bottom
      : entry.value;
  if (total === null) {
    return null;
  }
  return (category.direction === "higher" ? total : -total) / gamesPlayed;
}

function ratioParts(player: PlayerPeriod, category: LeagueCategory): RatioParts[] {
  const entry = categoryEntry(player.period.line, category);
  return entry.kind === "value" && entry.parts !== null ? [entry.parts] : [];
}

function scaleOf(
  category: LeagueCategory,
  rostered: readonly PlayerPeriod[]
): CategoryScale | null {
  const parts = rostered.flatMap((player) => ratioParts(player, category));
  const bottom = sum(parts.map((part) => part.bottom));
  if (category.makeup.kind === "ratio" && bottom === 0) {
    return null;
  }
  const rosteredRatio =
    category.makeup.kind === "ratio" ? sum(parts.map((part) => part.top)) / bottom : null;
  const effects = rostered.flatMap(
    ({ period }) => perGameEffect(period, category, rosteredRatio) ?? []
  );
  if (effects.length === 0) {
    return null;
  }
  const mean = sum(effects) / effects.length;
  const spread = Math.sqrt(sum(effects.map((effect) => (effect - mean) ** 2)) / effects.length);
  return roundScore(spread) === 0 ? null : { rosteredRatio, mean, spread };
}

/**
 * Measures each league category on the rostered players with a known value.
 * A category that nobody has a value in, or where all are equal, gets no
 * scale and so scores nobody.
 */
export function scoringPool(
  categories: readonly LeagueCategory[],
  rostered: readonly PlayerPeriod[]
): ScoringPool {
  // A fixed order keeps float sums, and so scores, the same however the players arrive.
  const ordered = [...rostered].sort(byPlayerKey);
  return {
    categories,
    scales: Object.fromEntries(
      categories.map((category) => [category.statId, scaleOf(category, ordered)])
    ),
  };
}

function scoresOf(
  pool: ScoringPool,
  period: PeriodTotals,
  measure: (effect: number, scale: CategoryScale) => number
): CategoryScores {
  return Object.fromEntries(
    pool.categories.map((category) => {
      const scale = pool.scales[category.statId];
      const effect = scale ? perGameEffect(period, category, scale.rosteredRatio) : null;
      return [
        category.statId,
        scale === null || effect === null ? null : roundScore(measure(effect, scale)),
      ];
    })
  );
}

/**
 * A player's score in every league category: standard deviations better (above
 * 0) or worse than the average rostered player, turnovers included.
 */
export function holdScores(pool: ScoringPool, period: PeriodTotals): CategoryScores {
  return scoresOf(pool, period, (effect, scale) => (effect - scale.mean) / scale.spread);
}

/**
 * What one game adds in every league category, in the same standard deviations
 * but measured from an empty slot. A streamer fills a slot that would
 * otherwise give nothing, so a below-average player's extra game still helps.
 */
export function streamScores(pool: ScoringPool, period: PeriodTotals): CategoryScores {
  return scoresOf(pool, period, (effect, scale) => effect / scale.spread);
}

/** The categories with a scale that pass the given test, in the league's order. */
function countedIn(pool: ScoringPool, counts: (statId: string) => boolean): string[] {
  return pool.categories
    .map((category) => category.statId)
    .filter((statId) => pool.scales[statId] !== null && counts(statId));
}

/** The mean of the counted categories' scores; null when any is unknown or none counts. */
function meanScore(scores: CategoryScores, counted: readonly string[]): number | null {
  const known = counted.flatMap((statId) => scores[statId] ?? []);
  return known.length === 0 || known.length < counted.length
    ? null
    : roundScore(sum(known) / counted.length);
}

/**
 * One number for how good a player is over a period: the mean of their hold
 * scores in the categories that aren't punted, higher being better. Players
 * compare when their pool was measured on the same period. Null when a
 * counted category is unknown. Holds rank by it, and so does any other rule
 * that compares players, such as the report's drop signal.
 */
export function playerScore(
  pool: ScoringPool,
  period: PeriodTotals,
  punts: ReadonlySet<string>
): number | null {
  return meanScore(
    holdScores(pool, period),
    countedIn(pool, (statId) => !punts.has(statId))
  );
}

/**
 * What one more game from the player adds this week: the mean of their stream
 * scores in the categories in play that aren't punted. Null when a counted
 * category is unknown or none counts. Streams rank by it times games, and the
 * report's swap comparison uses it too.
 */
export function oneGameScore(
  pool: ScoringPool,
  period: PeriodTotals,
  punts: ReadonlySet<string>,
  categoriesInPlay: ReadonlySet<string>
): number | null {
  return meanScore(
    streamScores(pool, period),
    countedIn(pool, (statId) => categoriesInPlay.has(statId) && !punts.has(statId))
  );
}

type Placing<Row extends RankedPlayer> = Omit<Row, "rank"> | UnrankedPlayer;

function isUnranked(placing: object): placing is UnrankedPlayer {
  return "reason" in placing;
}

/** Why a player with an unknown score has none. */
function withoutScore(
  { playerKey, period }: PlayerPeriod,
  scores: CategoryScores,
  counted: readonly string[]
): UnrankedPlayer {
  return {
    playerKey,
    reason: period.gamesPlayed === 0 ? "no-games-played" : "missing-categories",
    missingCategories: counted.filter((statId) => scores[statId] === null),
  };
}

function rankingOf<Row extends RankedPlayer>(
  pool: ScoringPool,
  candidates: readonly PlayerPeriod[],
  counts: (statId: string) => boolean,
  place: (player: PlayerPeriod, counted: readonly string[]) => Placing<Row>
): PickupRanking<Row> {
  const countedCategories = countedIn(pool, counts);
  const unscoredCategories = pool.categories
    .map((category) => category.statId)
    .filter((statId) => pool.scales[statId] === null);
  if (countedCategories.length === 0) {
    return { ranked: [], unranked: [], countedCategories, unscoredCategories };
  }
  const placings = candidates.map((player) => place(player, countedCategories));
  const rows = placings
    .filter((placing): placing is Omit<Row, "rank"> => !isUnranked(placing))
    .sort((a, b) => b.score - a.score || byPlayerKey(a, b));
  const ranks = competitionRanks(
    rows.map((row) => row.score),
    "higher"
  );
  return {
    ranked: rows.map((row, index) => ({ ...row, rank: ranks[index] }) as Row),
    unranked: placings.filter(isUnranked).sort(byPlayerKey),
    countedCategories,
    unscoredCategories,
  };
}

/**
 * Long-term holds, best first by `playerScore`, which leaves punts out. This week's games and score play no part. A player with
 * an unknown counted category is left out and named, not scored on the rest.
 */
export function rankHolds(
  pool: ScoringPool,
  candidates: readonly PlayerPeriod[],
  punts: ReadonlySet<string>
): PickupRanking<RankedPlayer> {
  return rankingOf<RankedPlayer>(
    pool,
    candidates,
    (statId) => !punts.has(statId),
    (player, counted) => {
      const categoryScores = holdScores(pool, player.period);
      const score = playerScore(pool, player.period, punts);
      return score === null
        ? withoutScore(player, categoryScores, counted)
        : { playerKey: player.playerKey, score, categoryScores };
    }
  );
}

/**
 * Streaming pickups, best first: what one game adds, on average, in the
 * categories still in play and not punted, times the games that fit an open lineup slot. A player
 * with no such game, or whose games are unknown, is left out and named.
 */
export function rankStreams(
  pool: ScoringPool,
  candidates: readonly PlayerPeriod[],
  punts: ReadonlySet<string>,
  { categoriesInPlay, openSlotGames }: StreamingWeek
): PickupRanking<RankedStream> {
  return rankingOf<RankedStream>(
    pool,
    candidates,
    (statId) => categoriesInPlay.has(statId) && !punts.has(statId),
    (player, counted) => {
      const { playerKey } = player;
      const games = openSlotGames.get(playerKey);
      if (games === undefined || games <= 0) {
        const reason = games === undefined ? "open-slot-games-unknown" : "no-open-slot-game";
        return { playerKey, reason, missingCategories: [] };
      }
      const categoryScores = streamScores(pool, player.period);
      const oneGame = oneGameScore(pool, player.period, punts, categoriesInPlay);
      return oneGame === null
        ? withoutScore(player, categoryScores, counted)
        : { playerKey, score: roundScore(oneGame * games), games, categoryScores };
    }
  );
}
