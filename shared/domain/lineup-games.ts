/**
 * How many of a team's games left this week get into its starting lineup. The
 * week is played out day by day with the best lineup that fits, so a game that
 * would only sit on the bench doesn't count.
 */
import type { RosterSlot } from "./league-rules";
import { startersInOrder } from "./open-slots";
import { bestFirst } from "./pickup-ranking";

/** A player on the team this week. */
export interface LineupGamesPlayer {
  readonly playerKey: string;
  readonly positions: readonly string[];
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

/** The best game first, so a lineup starts the best players it can. */
const byOneGame = bestFirst<LineupGamesPlayer>(
  ({ oneGame }) => oneGame,
  ({ playerKey }) => playerKey
);

/**
 * The dates each player's game gets into the starting lineup, when the team
 * starts everyone it can and the best players first. Null when what fits a
 * starting slot is unknown.
 */
export function gamesThatFit(
  { dates, rosterSlots, locks }: LineupWeek,
  players: readonly LineupGamesPlayer[]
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
