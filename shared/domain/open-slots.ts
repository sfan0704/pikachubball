/**
 * Which lineup slots a team leaves empty on a date, and which positions could
 * still fill one (FAN-222). It assumes the user starts everyone who plays that
 * day and can fit, so a slot counts as open only when nobody on the roster
 * could take it. Pure: no I/O, no clock.
 */
import type { RosterSlot } from "./league-rules";

/** One of the team's players who has a game on the date and is expected to play. */
export interface LineupPlayer {
  /** The positions the player can fill, for example ["PG", "SG"]. */
  readonly positions: readonly string[];
  /** The starting slot a player whose game has begun is locked into; null while they can still move. */
  readonly lockedSlot: string | null;
}

/** A date's starting slots once the team's players are placed. */
export interface OpenSlots {
  readonly startingSlots: number;
  readonly open: number;
  /** The positions that would fill an open slot, moving other players around if needed. */
  readonly positions: readonly string[];
}

/** Yahoo's tags for a player who may still play: game-time and day-to-day decisions, questionable, probable. */
const MAY_PLAY: ReadonlySet<string> = new Set(["GTD", "DTD", "Q", "P"]);

/** Whether a player with Yahoo's injury tag today (null when healthy) can be counted on for a game at all. */
export function mayPlay(designation: string | null): boolean {
  return designation === null || MAY_PLAY.has(designation);
}

/** Whether Yahoo's injury tag today says the player won't play again this season. */
export function isOutForSeason(designation: string | null): boolean {
  return designation === "OFS";
}

/**
 * Places one player, moving already placed ones to other slots they fit when
 * that frees a slot. `placed` holds each slot's player and changes only on success.
 */
function place(
  positions: readonly string[],
  slots: readonly (readonly string[])[],
  placed: (readonly string[] | null)[],
  tried: Set<number>
): boolean {
  return slots.some((fits, index) => {
    if (tried.has(index) || !fits.some((position) => positions.includes(position))) {
      return false;
    }
    tried.add(index);
    const current = placed[index];
    if (current !== null && !place(current, slots, placed, tried)) {
      return false;
    }
    placed[index] = positions;
    return true;
  });
}

/** Each starting slot once per count, less the ones locked players hold; null when what fits one is unknown. */
function freeSlots(
  rosterSlots: readonly RosterSlot[],
  players: readonly LineupPlayer[]
): (readonly string[])[] | null {
  const free: (readonly string[])[] = [];
  for (const slot of rosterSlots.filter(({ kind }) => kind === "starting")) {
    if (slot.fits === null) {
      return null;
    }
    const locked = players.filter(({ lockedSlot }) => lockedSlot === slot.position).length;
    for (let left = slot.count - locked; left > 0; left -= 1) {
      free.push(slot.fits);
    }
  }
  return free;
}

/**
 * Who starts on a date when the players are placed in the order given: an
 * earlier player keeps a place whatever comes after, so listing the best first
 * gives the best lineup. Players already locked in are left out of the answer,
 * their slots taken. Null when what fits a starting slot is unknown.
 */
export function startersInOrder<Player extends LineupPlayer>(
  rosterSlots: readonly RosterSlot[],
  players: readonly Player[]
): readonly Player[] | null {
  const slots = freeSlots(rosterSlots, players);
  if (slots === null) {
    return null;
  }
  const placed: (readonly string[] | null)[] = slots.map(() => null);
  return players.filter(
    ({ lockedSlot, positions }) => lockedSlot === null && place(positions, slots, placed, new Set())
  );
}

/**
 * The slots left open on a date by the team's players who play on it. Null
 * when the league has a starting slot the app doesn't know, since what fits
 * it can't be told.
 */
export function openSlots(
  rosterSlots: readonly RosterSlot[],
  players: readonly LineupPlayer[]
): OpenSlots | null {
  const slots = freeSlots(rosterSlots, players);
  if (slots === null) {
    return null;
  }
  const placed: (readonly string[] | null)[] = slots.map(() => null);
  for (const player of players.filter(({ lockedSlot }) => lockedSlot === null)) {
    place(player.positions, slots, placed, new Set());
  }
  const known = [...new Set(slots.flat())];
  return {
    startingSlots: rosterSlots
      .filter(({ kind }) => kind === "starting")
      .reduce((sum, { count }) => sum + count, 0),
    open: placed.filter((player) => player === null).length,
    positions: known.filter((position) => place([position], slots, [...placed], new Set())),
  };
}
