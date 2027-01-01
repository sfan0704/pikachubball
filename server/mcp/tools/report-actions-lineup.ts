/**
 * Both teams as they stand now, and the games their players still have this
 * week (FAN-222): what the win chances and the streaming order work from.
 */
import type { TeamDayResponse } from "../../../shared/api/daily-stats";
import {
  countedTotals,
  datesFrom,
  type LeagueCategory,
  type ScoringPool,
  type SnapshotPlayer,
  type TeamSnapshot,
  type WeekSnapshot,
} from "../../../shared/domain";
import type { ActionsRead } from "./report-actions-reads";
import { playerDays, type weekToDate } from "./team-day-players";

/** One player on the team today, in the slot they hold. */
export type RosterEntry = TeamDayResponse["players"][number];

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

/** A player as the forecast takes them: nobody in an IL or NA slot has games to start. */
function snapshotPlayer(
  read: ActionsRead,
  { player, slot, isStartingSlot }: RosterEntry
): SnapshotPlayer {
  const { playerKey, nbaTeam, positions, injuryToday } = player;
  return {
    playerKey,
    positions,
    designation: injuryToday?.designation ?? null,
    season: read.rostered.season.get(playerKey) ?? null,
    dates: isReserve(read, slot) ? [] : datesLeft(read, nbaTeam),
    startedToday:
      isStartingSlot && read.begun.has(nbaTeam)
        ? { slot, live: read.live.get(nbaTeam) ?? null }
        : null,
  };
}

/** One of the teams read, the user's first: what has counted this week, and who is on it now. */
export function teamSnapshot(
  read: ActionsRead,
  teamIndex: number,
  categories: readonly LeagueCategory[]
): TeamSnapshot {
  return {
    counted: countedTotals(playerDays(read.week.ranges[teamIndex].days), categories),
    players: rosterToday(read, teamIndex).map((entry) => snapshotPlayer(read, entry)),
  };
}

/** The rest of the week for the user's team alone, as open slots need it. */
export type OwnWeek = Pick<WeekSnapshot, "dates" | "rosterSlots" | "mine" | "pool">;

/** The user's team over the days left this week. */
export function ownWeek(read: ActionsRead, pool: ScoringPool): OwnWeek {
  return {
    dates: datesFrom(read.today, read.week.week.end),
    rosterSlots: read.rules.rosterSlots,
    mine: teamSnapshot(read, 0, pool.categories),
    pool,
  };
}
