/** What the page says about the rest of the week, and what the available-player rankings read. */
import type { ActionsReport, PickupRankingView, ReadyReport } from "@shared/api/daily-report";
import { REPORT_CUTOFFS, type LeagueCategory } from "@shared/domain";
import { categoryLabel } from "@/features/league/categories";
import { countText, listText } from "./report-text";

/** The actions report once there is one. */
export type WeekReport = ReadyReport<ActionsReport>;

type InPlay = NonNullable<WeekReport["categoriesInPlay"]>;

/** Which categories can still change this week, in one or two sentences. */
export function inPlayText(inPlay: InPlay, categories: readonly LeagueCategory[]): string {
  const named = (result: InPlay[string]["result"]) =>
    categories
      .filter(({ statId }) => (inPlay[statId]?.result ?? "not-checked") === result)
      .map(categoryLabel);
  const [open, settled, unchecked] = [named("yes"), named("no"), named("not-checked")];
  if (open.length === categories.length) {
    return `All ${open.length} categories are still in play.`;
  }
  const sentences = [
    open.length === 0
      ? "No category is known to be in play."
      : `${countText(open.length, "category is", "categories are")} still in play.`,
  ];
  if (settled.length > 0) {
    sentences.push(`${listText(settled)} ${settled.length === 1 ? "looks" : "look"} settled.`);
  }
  if (unchecked.length > 0) {
    sentences.push(
      `${listText(unchecked)} ${unchecked.length === 1 ? "wasn't" : "weren't"} checked.`
    );
  }
  return sentences.join(" ");
}

/** Whether nobody could be ranked for the week because the open slots aren't known. */
export function slotsUnknown({ openLineupSlots }: WeekReport): boolean {
  return openLineupSlots.days === null;
}

/** How many players were read, and how many a ranking leaves out and why. */
export function poolText(playersRead: number, { leftOut, playersUnranked }: PickupRankingView) {
  const { "no-open-slot-game": noSlot = 0, ...unscored } = playersUnranked;
  const notScored = Object.values(unscored).reduce((sum, count) => sum + count, 0);
  const reasons = [
    { count: leftOut.tooFewGames, why: `with under ${REPORT_CUTOFFS.pickupMinGames} games` },
    { count: leftOut.out ?? 0, why: "who are out" },
    { count: noSlot, why: "without a game that fits an open slot" },
    { count: notScored, why: "who couldn't be rated" },
  ].filter(({ count }) => count > 0);
  const read = `${countText(playersRead, "available player")} read.`;
  return reasons.length === 0
    ? read
    : `${read} Left out: ${listText(reasons.map(({ count, why }) => `${count} ${why}`))}.`;
}
