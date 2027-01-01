/**
 * The nights one open roster spot could help on (FAN-251): which starting slots
 * the user's own players leave open, and which of them an added player could fill.
 */
import type { LeagueRules } from "./league-rules";
import { mayPlay, openSlots, type LineupPlayer, type OpenSlots } from "./open-slots";
import type { WeekSnapshot } from "./win-forecast";

/** A date left this week, its starting slots, how many stay open and the positions that fill one. */
export interface OpenNight extends OpenSlots {
  readonly date: string;
}

/** When an available player could play for the user if added. */
export interface StreamDates {
  readonly positions: readonly string[];
  /** Their games this week that haven't tipped off. */
  readonly dates: readonly string[];
  /** The day they clear waivers; null for a free agent. */
  readonly clearsOn: string | null;
}

/**
 * The slots left open on each date from today, if the user starts every healthy
 * player who has a game. Null when it can't be told: what fits a starting slot
 * is unknown, or a healthy player's schedule wasn't read.
 */
export function openNights({
  dates,
  rosterSlots,
  mine,
}: Pick<WeekSnapshot, "dates" | "rosterSlots" | "mine">): readonly OpenNight[] | null {
  if (mine.players.some((player) => mayPlay(player.designation) && player.dates === null)) {
    return null;
  }
  const today = dates[0];
  const nights: OpenNight[] = [];
  for (const date of dates) {
    const playing = mine.players.flatMap((player): LineupPlayer[] => {
      if (date === today && player.startedToday !== null) {
        return [{ positions: player.positions, lockedSlot: player.startedToday.slot }];
      }
      return mayPlay(player.designation) && player.dates?.includes(date) === true
        ? [{ positions: player.positions, lockedSlot: null }]
        : [];
    });
    const slots = openSlots(rosterSlots, playing);
    if (slots === null) {
      return null;
    }
    nights.push({ date, ...slots });
  }
  return nights;
}

/** The nights an add made today could fill: tonight is one only when the league counts an add the same day. */
export function nightsForAdds(
  nights: readonly OpenNight[],
  { addsCountSameDay }: Pick<LeagueRules, "addsCountSameDay">
): readonly OpenNight[] {
  return addsCountSameDay === true ? nights : nights.slice(1);
}

/** The open nights an available player would fill: they have a game, have cleared waivers and fit the slot. */
export function nightsFor(
  nights: readonly Pick<OpenNight, "date" | "positions">[],
  { positions, dates, clearsOn }: StreamDates
): string[] {
  return nights
    .filter(
      (night) =>
        dates.includes(night.date) &&
        (clearsOn === null || night.date >= clearsOn) &&
        night.positions.some((position) => positions.includes(position))
    )
    .map(({ date }) => date);
}
