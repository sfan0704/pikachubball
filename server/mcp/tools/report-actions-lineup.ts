/**
 * The rest of the user's week, day by day: which lineup slots stay open, and
 * each player's games that would fit one (FAN-222).
 */
import type { TeamDayResponse } from "../../../shared/api/daily-stats";
import { datesFrom, mayPlay, openSlots, type LineupPlayer } from "../../../shared/domain";
import type { PoolPlayer } from "../player-pool";
import type { ActionsRead } from "./report-actions-reads";
import type { weekToDate } from "./team-day-players";

/** One player on the team today, in the slot they hold. */
export type RosterEntry = TeamDayResponse["players"][number];

/** One date left this week and the slots the user's own players leave open on it. */
export interface OpenDay {
  readonly date: string;
  readonly startingSlots: number;
  readonly open: number;
  /** The positions an added player needs one of to get into the lineup. */
  readonly positionsThatFit: readonly string[];
}

/** The team's roster today, from its days so far this week; empty when today wasn't read. */
export function rosterToday(
  read: { readonly today: string; readonly week: Awaited<ReturnType<typeof weekToDate>> },
  teamIndex: number
): readonly RosterEntry[] {
  const day = read.week.ranges[teamIndex]?.days.find(({ date }) => date === read.today);
  return day?.players ?? [];
}

/**
 * The dates an NBA team still has a game to start this scoring week: today's
 * until it tips off, then the later ones. Null when the schedule lacks the team.
 */
export function datesLeft(
  { schedules, begun, today }: ActionsRead,
  nbaTeam: string
): string[] | null {
  const schedule = schedules.get(nbaTeam);
  if (schedule === undefined) {
    return null;
  }
  return schedule.weekDays
    .filter(({ date, plays }) => plays && (date === today ? !begun.has(nbaTeam) : date > today))
    .map(({ date }) => date);
}

/** Whether the slot holds injured or not-active players: nobody in it can start or frees a spot for an add. */
export function isReserve({ rules }: Pick<ActionsRead, "rules">, slot: string): boolean {
  const kind = rules.rosterSlots.find(({ position }) => position === slot)?.kind;
  return kind === "injured" || kind === "not-active";
}

/** The user's players who can still go into a starting slot this week: not in an IL or NA slot, and not out. */
export function canStart(read: ActionsRead, { player, slot }: RosterEntry): boolean {
  return !isReserve(read, slot) && mayPlay(player.injuryToday?.designation ?? null);
}

/** The roster as the lineup of one date takes it: who can start, and who is already locked in. */
function lineupOn(read: ActionsRead, roster: readonly RosterEntry[], date: string): LineupPlayer[] {
  const locked = ({ player }: RosterEntry) => date === read.today && read.begun.has(player.nbaTeam);
  const lockedIn = roster.filter((entry) => locked(entry) && entry.isStartingSlot);
  const movable = roster.filter(
    (entry) =>
      !locked(entry) &&
      canStart(read, entry) &&
      datesLeft(read, entry.player.nbaTeam)?.includes(date) === true
  );
  return [
    ...lockedIn.map(({ player, slot }) => ({ positions: player.positions, lockedSlot: slot })),
    ...movable.map(({ player }) => ({ positions: player.positions, lockedSlot: null })),
  ];
}

/**
 * The slots left open on each date from today to the week's end, if the user
 * starts everyone who can play. Null when it can't be told: a starting slot
 * the app doesn't know, or one of the user's players missing from the schedule.
 */
export function openDays(read: ActionsRead, roster: readonly RosterEntry[]): OpenDay[] | null {
  if (roster.some(({ player }) => !read.schedules.has(player.nbaTeam))) {
    return null;
  }
  const days = datesFrom(read.today, read.week.week.end).map((date) => {
    const slots = openSlots(read.rules.rosterSlots, lineupOn(read, roster, date));
    return slots === null
      ? null
      : {
          date,
          startingSlots: slots.startingSlots,
          open: slots.open,
          positionsThatFit: slots.positions,
        };
  });
  return days.includes(null) ? null : days.filter((day) => day !== null);
}

/**
 * The dates left this week an available player could be started on if added, a
 * waiver player only from the day they clear. Null when the schedule lacks their team.
 */
export function datesOnceAdded(
  read: ActionsRead,
  { player, ownership }: PoolPlayer
): string[] | null {
  const from = ownership.kind === "waivers" ? ownership.clearsOn : read.today;
  return datesLeft(read, player.nbaTeam)?.filter((date) => date >= from) ?? null;
}

/** The dates an available player would fill an open slot. Null when that can't be told. */
export function openSlotDates(
  read: ActionsRead,
  days: readonly OpenDay[] | null,
  row: PoolPlayer
): string[] | null {
  const dates = datesOnceAdded(read, row);
  if (days === null || dates === null) {
    return null;
  }
  return days
    .filter(
      ({ date, positionsThatFit }) =>
        dates.includes(date) &&
        positionsThatFit.some((position) => row.player.positions.includes(position))
    )
    .map(({ date }) => date);
}
