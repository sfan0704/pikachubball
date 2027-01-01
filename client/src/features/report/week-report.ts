/** What the page reads from the week's report. */
import type { ActionsReport, Pickup, ReadyReport } from "@shared/api/daily-report";
import { weekdayOf } from "@/features/daily-stats/players-model";

/** The actions report once there is one. */
export type WeekReport = ReadyReport<ActionsReport>;

/** Whether nobody could be ranked for the week because the open slots aren't known. */
export function slotsUnknown({ openLineupSlots }: WeekReport): boolean {
  return openLineupSlots.days === null;
}

/** "Includes 3 live games": the games in progress already in the numbers; null when Yahoo doesn't say. */
export function liveGamesText({
  opponent,
  gamesLive: { mine, theirs },
}: WeekReport["score"]): string | null {
  const other = opponent === null ? 0 : theirs;
  if (mine === null || other === null) {
    return null;
  }
  const live = mine + other;
  return live === 0
    ? "No live games now"
    : `Includes ${live} live ${live === 1 ? "game" : "games"}`;
}

/** One day of a player's week: a game that fits an open slot, the day they clear waivers, or neither. */
export interface PlayerDay {
  readonly date: string;
  readonly kind: "fits" | "clears" | "none";
}

/** A player's days left this week. */
export function playerDays(
  { owner, openSlotGames }: Pickup,
  dates: readonly string[]
): PlayerDay[] {
  return dates.map((date) => {
    if (owner.kind === "waivers" && owner.clearsOn === date) {
      return { date, kind: "clears" };
    }
    return { date, kind: openSlotGames?.dates.includes(date) ? "fits" : "none" };
  });
}

/** The days in words: "Fits an open slot Wed, Fri. Clears waivers Thu." */
export function playerDaysText({ owner, openSlotGames }: Pickup): string {
  const fits = (openSlotGames?.dates ?? []).map(weekdayOf);
  return [
    fits.length > 0 ? `Fits an open slot ${fits.join(", ")}.` : null,
    owner.kind === "waivers" ? `Clears waivers ${weekdayOf(owner.clearsOn)}.` : null,
  ]
    .filter((sentence) => sentence !== null)
    .join(" ");
}
