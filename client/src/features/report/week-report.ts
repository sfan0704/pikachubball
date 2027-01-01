/** What the page reads from the week's report. */
import type { ActionsReport, ReadyReport, WeekPickup } from "@shared/api/daily-report";
import { weekdayOf } from "@/features/daily-stats/players-model";

/** The actions report once there is one. */
export type WeekReport = ReadyReport<ActionsReport>;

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

/** One day of a player's week: a night that counts, one that fits an open slot but doesn't count, the day they clear waivers, or neither. */
export interface PlayerDay {
  readonly date: string;
  readonly kind: "counted" | "fits" | "clears" | "none";
}

/** The nights of a player that a list shows. */
type ShownNights = Pick<WeekPickup, "owner" | "countedNights" | "unusedNights">;

/** A player's days left this week. */
export function playerDays(
  { owner, countedNights, unusedNights }: ShownNights,
  dates: readonly string[]
): PlayerDay[] {
  return dates.map((date) => {
    if (countedNights.includes(date)) {
      return { date, kind: "counted" };
    }
    if (owner.kind === "waivers" && owner.clearsOn === date) {
      return { date, kind: "clears" };
    }
    return { date, kind: unusedNights.includes(date) ? "fits" : "none" };
  });
}

/** The days in words: "Counts Wed, Fri. Fits, but not counted, Sun. Clears waivers Thu." */
export function playerDaysText({ owner, countedNights, unusedNights }: ShownNights): string {
  const named = (nights: readonly string[]) => nights.map(weekdayOf).join(", ");
  return [
    countedNights.length > 0 ? `Counts ${named(countedNights)}.` : null,
    unusedNights.length > 0 ? `Fits, but not counted, ${named(unusedNights)}.` : null,
    owner.kind === "waivers" ? `Clears waivers ${weekdayOf(owner.clearsOn)}.` : null,
  ]
    .filter((sentence) => sentence !== null)
    .join(" ");
}
