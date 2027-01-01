/**
 * The nights one open roster spot could help on (FAN-251): which starting slots
 * the user's own players leave open, and which of them an added player could fill.
 */
import type { LeagueRules } from "./league-rules";
import { mayPlay, openSlots, type LineupPlayer } from "./open-slots";
import type { WeekSnapshot } from "./win-forecast";

/** A date left this week with an open starting slot, and the positions that fill one. */
export interface OpenNight {
  readonly date: string;
  readonly positions: readonly string[];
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
 * The nights an add could still fill an open slot, if the user starts every
 * healthy player who has a game. Tonight is one only when the league counts an
 * add the same day. Null when what fits a starting slot is unknown.
 */
export function openNights(
  { dates, rosterSlots, mine }: Pick<WeekSnapshot, "dates" | "rosterSlots" | "mine">,
  { addsCountSameDay }: Pick<LeagueRules, "addsCountSameDay">
): readonly OpenNight[] | null {
  const today = dates[0];
  const nights: OpenNight[] = [];
  for (const date of addsCountSameDay === true ? dates : dates.slice(1)) {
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
    if (slots.open > 0) {
      nights.push({ date, positions: slots.positions });
    }
  }
  return nights;
}

/** The open nights an available player would fill: they have a game, have cleared waivers and fit the slot. */
export function nightsFor(
  nights: readonly OpenNight[],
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
