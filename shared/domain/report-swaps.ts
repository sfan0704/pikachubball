/**
 * The daily report's swap comparison (FAN-235): what the rest of the week
 * looks like with each pickup in and each weak player out, beside keeping the
 * add. The week is played out day by day with the best lineup that fits, so a
 * swap that only moves someone to the bench gains nothing. It is a pace from
 * season averages, not a projection, and it leaves keeper prices out.
 */
import { categoryParts, categoryTotal, type CategoryValues, type StatTotals } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import type { RosterSlot } from "./league-rules";
import { startersInOrder } from "./open-slots";
import { addTotals } from "./projected-totals";
import { finishAtPace, type TeamPace } from "./report-category";
import { checked, type Check, type Condition } from "./report-check";
import { REPORT_CUTOFFS } from "./report-cutoffs";
import { statOf } from "./stat-value";
import type { LeagueCategory } from "./team-table";

/** A player who is, or could be, on the user's team this week. */
export interface SwapPlayer {
  readonly playerKey: string;
  readonly positions: readonly string[];
  /** Season totals; null when unknown. */
  readonly season: PeriodTotals | null;
  /** What one of their games adds (`oneGameScore`); null when unknown. */
  readonly oneGame: number | null;
  /** The dates left this week they can be started on. */
  readonly dates: readonly string[];
}

/** A starting slot already taken by a player whose game has begun. */
export interface WeekLock {
  readonly date: string;
  readonly slot: string;
}

/** The rest of the week's lineup slots. */
export interface LineupWeek {
  readonly dates: readonly string[];
  readonly rosterSlots: readonly RosterSlot[];
  readonly locks: readonly WeekLock[];
}

/** Everything the comparison needs besides the players it swaps. */
export interface SwapSetting {
  readonly week: LineupWeek;
  readonly roster: readonly SwapPlayer[];
  /** The user's team at its pace, which the changes are added to. */
  readonly pace: TeamPace;
  /** The categories to compare: in play and not punted. */
  readonly categories: readonly LeagueCategory[];
}

/** One swap beside keeping the add. */
export interface Swap {
  readonly add: string;
  /** Null when an open roster spot means nobody has to go. */
  readonly drop: string | null;
  /** What the week gains, in the streaming score's unit; null when a number behind it is missing. */
  readonly score: number | null;
  /** The added player's games that get into the lineup. */
  readonly addedGames: number;
  /** The dropped player's games that would have been in the lineup. */
  readonly lostGames: number;
  /** The change in each compared category's finish at pace, by stat id; null when unknown. */
  readonly change: CategoryValues;
}

/** Scores are rounded here so float noise can't separate equal swaps. */
const SCORE_DECIMALS = 9;

/** The best game first, unknown last; equal players by key, so a lineup never varies. */
function byOneGame(a: SwapPlayer, b: SwapPlayer): number {
  const [x, y] = [a.oneGame ?? -Infinity, b.oneGame ?? -Infinity];
  if (x !== y) {
    return x > y ? -1 : 1;
  }
  return a.playerKey < b.playerKey ? -1 : 1;
}

/**
 * The dates each player's game gets into the starting lineup, when the team
 * starts everyone it can and the best players first. Null when what fits a
 * starting slot is unknown.
 */
export function gamesThatFit(
  { dates, rosterSlots, locks }: LineupWeek,
  players: readonly SwapPlayer[]
): ReadonlyMap<string, readonly string[]> | null {
  const best = [...players].sort(byOneGame);
  const fitting = new Map<string, string[]>(best.map(({ playerKey }) => [playerKey, []]));
  for (const date of dates) {
    const taken = locks
      .filter((lock) => lock.date === date)
      .map(({ slot }) => ({ playerKey: null, positions: [], lockedSlot: slot }));
    const free = best
      .filter((player) => player.dates.includes(date))
      .map(({ playerKey, positions }) => ({ playerKey, positions, lockedSlot: null }));
    const starters = startersInOrder(rosterSlots, [...taken, ...free]);
    if (starters === null) {
      return null;
    }
    starters.forEach(({ playerKey }) => {
      if (playerKey !== null) {
        fitting.get(playerKey)?.push(date);
      }
    });
  }
  return fitting;
}

/** A player whose number of lineup games a swap changes, and by how many. */
interface GamesChange {
  readonly player: SwapPlayer;
  readonly games: number;
}

/** What the changed games add to the given stats; null where a player's average is unknown. */
function statsAdded(changes: readonly GamesChange[], statIds: readonly string[]): StatTotals {
  return Object.fromEntries(
    statIds.map((statId) => [
      statId,
      changes.reduce<number | null>((sum, { player: { season }, games }) => {
        const value = season === null ? null : statOf(season.line, statId);
        return sum === null ||
          season === null ||
          value?.kind !== "value" ||
          season.gamesPlayed === 0
          ? null
          : sum + (value.value / season.gamesPlayed) * games;
      }, 0),
    ])
  );
}

/** How far the category's finish at pace moves. */
function categoryChange(
  category: LeagueCategory,
  pace: TeamPace,
  changes: readonly GamesChange[]
): number | null {
  const added = statsAdded(changes, categoryParts(category));
  if (category.makeup.kind === "counting") {
    return added[category.statId] ?? null;
  }
  const kept = finishAtPace(pace, category);
  const [before, after] = [kept, addTotals(kept, added)].map((totals) =>
    categoryTotal(totals, category)
  );
  return before === null || after === null ? null : after - before;
}

/** The week's gain: each changed game at the player's one-game score. */
function gainOf(changes: readonly GamesChange[]): number | null {
  const gain = changes.reduce<number | null>(
    (sum, { player: { oneGame }, games }) =>
      sum === null || oneGame === null ? null : sum + oneGame * games,
    0
  );
  // Adding 0 turns -0 into 0.
  return gain === null ? null : Number(gain.toFixed(SCORE_DECIMALS)) + 0;
}

/** Best gain first, unknown last, then by the players' keys. */
function bySwapScore(a: Swap, b: Swap): number {
  const [x, y] = [a.score ?? -Infinity, b.score ?? -Infinity];
  if (x !== y) {
    return x > y ? -1 : 1;
  }
  return `${a.add} ${a.drop ?? ""}` < `${b.add} ${b.drop ?? ""}` ? -1 : 1;
}

/**
 * Every pickup in place of every listed drop, best first, each beside keeping
 * the add. A null drop adds the player to an open roster spot. Null when the
 * lineup can't be worked out.
 */
export function compareSwaps(
  { week, roster, pace, categories }: SwapSetting,
  pickups: readonly SwapPlayer[],
  drops: readonly (string | null)[]
): Swap[] | null {
  const kept = gamesThatFit(week, roster);
  if (kept === null) {
    return null;
  }
  const games = (fitting: ReadonlyMap<string, readonly string[]>, playerKey: string) =>
    fitting.get(playerKey)?.length ?? 0;
  const swapOf = (add: SwapPlayer, drop: string | null): Swap => {
    const after = [...roster.filter(({ playerKey }) => playerKey !== drop), add];
    const swapped = gamesThatFit(week, after) ?? new Map<string, string[]>();
    const changes = [...roster, add]
      .map((player) => ({
        player,
        games: games(swapped, player.playerKey) - games(kept, player.playerKey),
      }))
      .filter((change) => change.games !== 0);
    return {
      add: add.playerKey,
      drop,
      score: gainOf(changes),
      addedGames: games(swapped, add.playerKey),
      lostGames: drop === null ? 0 : games(kept, drop),
      change: Object.fromEntries(
        categories.map((category) => [category.statId, categoryChange(category, pace, changes)])
      ),
    };
  };
  return pickups.flatMap((add) => drops.map((drop) => swapOf(add, drop))).sort(bySwapScore);
}

/** The swaps of the few pickups whose best swap gains most, in the order given. */
export function bestPickups(swaps: readonly Swap[]): Swap[] {
  const scored = swaps.filter(({ score }) => score !== null);
  const pickups = [...new Set(scored.map(({ add }) => add))].slice(0, REPORT_CUTOFFS.swapPickups);
  return scored.filter(({ add }) => pickups.includes(add));
}

/** Why no swap beats keeping the add, or why it can't be told. */
export type SwapReason =
  | "no-opponent"
  | "no-adds-left"
  | "no-category-in-play"
  | "lineup-unknown"
  | "add-start-unknown"
  | "no-drop-candidate"
  | "missing-numbers"
  | "pool-incomplete"
  | "gain-too-small";

/** The numbers behind the swap check. */
export interface SwapNumbers {
  /** The best swap's gain; null when nothing was compared. */
  readonly bestGain: number | null;
  readonly minGain: number;
  /** Adds left this week or season, whichever is fewer; null when unknown or uncapped. */
  readonly addsLeft: number | null;
  readonly swapsCompared: number;
  /** Swaps with a missing number, which could be better than they look. */
  readonly swapsUnknown: number;
  readonly poolComplete: boolean;
}

/** What the swap check judges. */
export interface SwapEvidence {
  readonly swaps: readonly Swap[];
  readonly addsLeft: number | null;
  readonly poolComplete: boolean;
  /** Something that settles the answer before any swap is weighed; null when nothing does. */
  readonly settled: { readonly result: "no" | "not-checked"; readonly reason: SwapReason } | null;
}

/** Whether the best swap is worth an add, and the reason when it isn't or can't be told. */
function judged(best: number | null, unknown: number, poolComplete: boolean) {
  const beats: Condition = best !== null && best >= REPORT_CUTOFFS.swapMinGain;
  if (beats) {
    return { condition: true, reason: null };
  }
  if (unknown > 0) {
    return { condition: null, reason: "missing-numbers" } as const;
  }
  return poolComplete
    ? ({ condition: false, reason: "gain-too-small" } as const)
    : ({ condition: null, reason: "pool-incomplete" } as const);
}

/**
 * Whether the best swap beats keeping the add: its gain reaches the cut-off. A
 * pool that wasn't read to its end, or a swap with a missing number, can give
 * a yes but never a no. Without an add left the answer is no, whatever the gain.
 */
export function swapCheck({
  swaps,
  addsLeft,
  poolComplete,
  settled,
}: SwapEvidence): Check<SwapNumbers> & { readonly reason: SwapReason | null } {
  const gains = swaps.flatMap(({ score }) => score ?? []);
  const numbers: SwapNumbers = {
    bestGain: gains.length === 0 ? null : Math.max(...gains),
    minGain: REPORT_CUTOFFS.swapMinGain,
    addsLeft,
    swapsCompared: gains.length,
    swapsUnknown: swaps.length - gains.length,
    poolComplete,
  };
  if (addsLeft === 0) {
    return { result: "no", numbers, reason: "no-adds-left" };
  }
  if (settled !== null) {
    return { ...settled, numbers };
  }
  const { condition, reason } = judged(numbers.bestGain, numbers.swapsUnknown, poolComplete);
  return { ...checked(condition, numbers), reason };
}
