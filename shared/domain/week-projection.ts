/**
 * Where a team's week is heading (FAN-250): what has counted plus each player's
 * season average over the games they are likely to play. Players are projected
 * one by one, so an injured starter's numbers never reach the total.
 */
import { partsOfAll, type StatTotals } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import type { LiveProgress } from "./game-state";
import type { RosterSlot } from "./league-rules";
import { gamesThatFit } from "./lineup-games";
import { mayPlay } from "./open-slots";
import { oneGameScore, type ScoringPool } from "./pickup-ranking";
import { addTotals, sumKnown } from "./projected-totals";
import { statPerGame } from "./recent-form";
import type { LeagueCategory } from "./team-table";

/** One player on a team at the moment the forecast is made. */
export interface SnapshotPlayer {
  readonly playerKey: string;
  readonly positions: readonly string[];
  /** Yahoo's injury tag now, null when healthy. A player who is out adds nothing until Yahoo lifts it. */
  readonly designation: string | null;
  /** The season so far; null when it wasn't read. */
  readonly season: PeriodTotals | null;
  /**
   * The dates left they can still be started on: games that haven't tipped
   * off, and none for a player in an injured slot. Null when the schedule
   * wasn't read.
   */
  readonly dates: readonly string[] | null;
  /** The starting slot they hold in a game that began today, and how far it is while it's played; null otherwise. */
  readonly startedToday: { readonly slot: string; readonly live: LiveProgress | null } | null;
}

/** One team at the moment the forecast is made. */
export interface TeamSnapshot {
  /** What has counted so far, live games included, by stat id. */
  readonly counted: StatTotals;
  readonly players: readonly SnapshotPlayer[];
}

/** The days left and the lineup both teams fill. */
export interface LineupDays {
  /** Today to the week's last day. */
  readonly dates: readonly string[];
  readonly rosterSlots: readonly RosterSlot[];
}

/** A player's games still to come: how many to expect, and the variance of that number. */
export interface ExpectedGames {
  readonly season: PeriodTotals;
  readonly expected: number;
  readonly variance: number;
}

/** Why a team's week can't be projected. */
export type ProjectionGap =
  "average-not-read" | "lineup-unknown" | "schedule-not-read" | "live-game-unreadable";

/** A team's expected games, or why they can't be told. */
export type TeamAhead =
  | {
      readonly kind: "known";
      readonly games: readonly ExpectedGames[];
      /** How many games not yet begun get into the lineup. */
      readonly gamesLeft: number;
      /** Players with games left who haven't played this season: with no average, they add nothing. */
      readonly withoutAverage: readonly string[];
    }
  | { readonly kind: "unknown"; readonly reason: ProjectionGap };

/**
 * The share of their team's games that players who played the last one went on
 * to play, and the variance of the number played, by games left. Measured on
 * the 2025-26 season's regulars (18 or more minutes a game).
 */
const PARTICIPATION = [
  { rate: 0.910947633, variance: 0.081122043 },
  { rate: 0.893563358, variance: 0.253918217 },
  { rate: 0.88392254, variance: 0.509335425 },
  { rate: 0.872318964, variance: 0.850861846 },
] as const;

/** How many of a healthy player's games left to expect; past four, the four-game rate holds. */
export function expectedGames(season: PeriodTotals, games: number): ExpectedGames {
  if (games === 0) {
    return { season, expected: 0, variance: 0 };
  }
  const measured = Math.min(games, PARTICIPATION.length);
  const { rate, variance } = PARTICIPATION[measured - 1];
  return { season, expected: rate * games, variance: variance * (games / measured) ** 2 };
}

const QUARTERS = 4;
const QUARTER_MINUTES = 12;

/** "End of 3rd", "End Q3": the quarter that just ended. */
const QUARTER_OVER = /\bend\b.*\bQ?([1-4])(?:st|nd|rd|th|Q)?\b/i;

/** The unplayed share when Yahoo sends words in place of a clock; null when they don't say. */
function unplayedInWords(text: string): number | null {
  if (/\bOT\d?\b|overtime/i.test(text)) {
    return 0;
  }
  if (/\bhalf\s?time\b/i.test(text)) {
    return 0.5;
  }
  const ended = QUARTER_OVER.exec(text);
  return ended === null ? null : (QUARTERS - Number(ended[1])) / QUARTERS;
}

/**
 * The share of a live game still to be played; null when Yahoo's text doesn't
 * say. Overtime leaves none, because averages come from 48-minute games.
 */
export function unplayedShare(progress: LiveProgress): number | null {
  if (progress.kind === "text") {
    return unplayedInWords(progress.text);
  }
  const [minutes, seconds] = progress.clock.split(":").map(Number);
  const inQuarter = (minutes + seconds / 60) / QUARTER_MINUTES;
  return progress.period > QUARTERS ? 0 : (QUARTERS - progress.period + inQuarter) / QUARTERS;
}

/**
 * The games each player gets into the lineup, best players first. Both teams
 * are ordered the same way, by what one game adds across every category, so a
 * punt never changes a projected final.
 */
function lineupGames(
  { dates, rosterSlots }: LineupDays,
  team: TeamSnapshot,
  healthy: readonly SnapshotPlayer[],
  pool: ScoringPool
) {
  const everyCategory = new Set(pool.categories.map(({ statId }) => statId));
  return gamesThatFit(
    {
      dates,
      rosterSlots,
      locks: team.players.flatMap(({ startedToday }) =>
        startedToday === null ? [] : [{ date: dates[0], slot: startedToday.slot }]
      ),
    },
    healthy.map(({ playerKey, positions, season, dates: own }) => ({
      playerKey,
      positions,
      oneGame: season === null ? null : oneGameScore(pool, season, new Set(), everyCategory),
      dates: own ?? [],
    }))
  );
}

/**
 * The dates each healthy player gets into the lineup, as the forecast counts
 * them. Null when a starting slot or a schedule is unknown.
 */
export function startableDates(
  days: LineupDays,
  team: TeamSnapshot,
  pool: ScoringPool
): ReadonlyMap<string, readonly string[]> | null {
  const healthy = team.players.filter(({ designation }) => mayPlay(designation));
  return healthy.some(({ dates }) => dates === null)
    ? null
    : lineupGames(days, team, healthy, pool);
}

/** A player's expected games: those that fit the lineup, and what is left of one being played. */
function gamesOf(
  { season, startedToday }: SnapshotPlayer,
  fitting: number
): readonly ExpectedGames[] | ProjectionGap {
  const live = startedToday?.live ?? null;
  const unplayed = live === null ? 0 : unplayedShare(live);
  if (unplayed === null) {
    return "live-game-unreadable";
  }
  if (fitting === 0 && unplayed === 0) {
    return [];
  }
  if (season === null) {
    return "average-not-read";
  }
  // A player in a live game is playing, so what is left of it gets no play rate.
  const rest = { season, expected: unplayed, variance: 0 };
  return [expectedGames(season, fitting), rest].filter(({ expected }) => expected > 0);
}

/**
 * The games a team's healthy players have left, bench players filling the
 * slots that stay open. Players come in any order; the result's order is fixed,
 * so sums over it are the same each time.
 */
export function teamAhead(days: LineupDays, team: TeamSnapshot, pool: ScoringPool): TeamAhead {
  const healthy = team.players
    .filter(({ designation }) => mayPlay(designation))
    .sort((a, b) => (a.playerKey < b.playerKey ? -1 : 1));
  if (healthy.some(({ dates }) => dates === null)) {
    return { kind: "unknown", reason: "schedule-not-read" };
  }
  const noAverage = healthy.filter(({ season }) => season?.gamesPlayed === 0);
  const playing = healthy.filter((player) => !noAverage.includes(player));
  const fitting = lineupGames(days, team, playing, pool);
  if (fitting === null) {
    return { kind: "unknown", reason: "lineup-unknown" };
  }
  const games: ExpectedGames[] = [];
  for (const player of playing) {
    const own = gamesOf(player, fitting.get(player.playerKey)?.length ?? 0);
    if (typeof own === "string") {
      return { kind: "unknown", reason: own };
    }
    games.push(...own);
  }
  const withoutAverage = noAverage
    .filter(
      ({ dates, startedToday }) => dates?.length !== 0 || (startedToday?.live ?? null) !== null
    )
    .map(({ playerKey }) => playerKey);
  const gamesLeft = [...fitting.values()].reduce((sum, dates) => sum + dates.length, 0);
  return { kind: "known", games, gamesLeft, withoutAverage };
}

/** A team's projected final: what has counted plus every expected game at the season average. */
export function projectedFinal(
  counted: StatTotals,
  games: readonly ExpectedGames[],
  categories: readonly LeagueCategory[]
): StatTotals {
  const toCome = Object.fromEntries(
    partsOfAll(categories).map((statId) => [
      statId,
      sumKnown(
        games.map(({ season, expected }) => {
          const average = statPerGame(season, statId);
          return average === null ? null : average * expected;
        })
      ),
    ])
  );
  return addTotals(toCome, counted);
}
