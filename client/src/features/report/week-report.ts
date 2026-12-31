/**
 * What the report says about the rest of the user's week: the pace in each
 * category, the players worth weighing, and what the pickup rankings read.
 */
import type {
  ActionsReport,
  PickupRankingView,
  ReadyReport,
  ReportedPlayer,
} from "@shared/api/daily-report";
import {
  compareCategories,
  isPercentage,
  REPORT_CUTOFFS,
  type CategoryResult,
  type LeagueCategory,
} from "@shared/domain";
import { boxScorePercent, categoryLabel, UNAVAILABLE } from "@/features/league/categories";
import { sellHighNote, trendNote } from "./player-findings";
import { countText, isUnchecked, listText, type Note } from "./report-text";

/** The actions report once there is one. */
export type WeekReport = ReadyReport<ActionsReport>;

type InPlay = NonNullable<WeekReport["categoriesInPlay"]>;

/** One category's place at the end of the week if both teams keep their pace. */
export interface PaceCell {
  readonly category: LeagueCategory;
  /** Who leads at that pace, from the user's side. */
  readonly result: CategoryResult;
  readonly mine: string;
  readonly theirs: string;
}

/** A total at pace: a percentage as ".482", another ratio to two places, a count as a whole number. */
function paceText(category: LeagueCategory, value: number | null): string {
  if (value === null) {
    return UNAVAILABLE;
  }
  if (isPercentage(category)) {
    return boxScorePercent(value);
  }
  return category.makeup.kind === "ratio" ? value.toFixed(2) : String(Math.round(value));
}

/** Every category at pace. One that wasn't checked has no leader and no numbers, rather than half of them. */
export function paceCells(inPlay: InPlay, categories: readonly LeagueCategory[]): PaceCell[] {
  const atPace = (side: "mine" | "theirs") =>
    Object.fromEntries(
      categories.map(({ statId }) => {
        const check = inPlay[statId];
        return [
          statId,
          check === undefined || isUnchecked(check) ? null : check.numbers[side].atPace,
        ];
      })
    );
  const [mine, theirs] = [atPace("mine"), atPace("theirs")];
  return compareCategories(categories, mine, theirs).categories.map((entry) => ({
    category: entry.category,
    result: entry.result,
    mine: paceText(entry.category, entry.mine),
    theirs: paceText(entry.category, entry.theirs),
  }));
}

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

/** A player worth weighing, and why. */
export interface WeighedPlayer {
  readonly playerKey: string;
  readonly name: string;
  readonly notes: readonly Note[];
  /** Whether the player played on the report date, so there are details to open. */
  readonly hasDetails: boolean;
}

type DropSignal = WeekReport["dropSignals"][number];

/** The user's players with a minutes trend or a sell-high signal, then those with only a drop signal. */
export function playersToWeigh(
  players: readonly ReportedPlayer[],
  dropSignals: readonly DropSignal[]
): WeighedPlayer[] {
  const drops = new Map(
    dropSignals
      .filter(({ result }) => result === "yes")
      .map(({ playerKey, name, numbers }) => [
        playerKey,
        {
          name,
          note: {
            tag: "Drop signal",
            text: `${numbers.betterFreeAgents} free agents rate better, over the season and the last 14 days.`,
          },
        },
      ])
  );
  const played = players.flatMap(({ playerKey, name, findings }) => {
    const drop = drops.get(playerKey);
    drops.delete(playerKey);
    const notes = [trendNote(findings), sellHighNote(findings), drop?.note ?? null].filter(
      (note) => note !== null
    );
    return notes.length === 0 ? [] : [{ playerKey, name, notes, hasDetails: true }];
  });
  const others = [...drops].map(([playerKey, { name, note }]) => ({
    playerKey,
    name,
    notes: [note],
    hasDetails: false,
  }));
  return [...played, ...others];
}

/** Why some players' drop signal couldn't be checked. */
function uncheckedDropText(unchecked: readonly DropSignal[]): string {
  const minimum = REPORT_CUTOFFS.recentMinGames;
  const few = unchecked.filter(({ numbers }) => (numbers.last14Games ?? 0) < minimum).length;
  const others = unchecked.length - few;
  const sentences =
    few === 0
      ? []
      : [`${countText(few, "player has", "players have")} under ${minimum} games in 14 days.`];
  if (others > 0) {
    const complete = unchecked.every(({ numbers }) => numbers.poolComplete);
    sentences.push(
      `${countText(others, "player")} couldn't be compared, because ${
        complete ? "some numbers are missing" : "Yahoo stopped partway through the player list"
      }.`
    );
  }
  return sentences.join(" ");
}

/** What the drop check found when it isn't a signal: nobody, or not everyone checked. Null when signals say it all. */
export function dropNote(dropSignals: readonly DropSignal[]): Note | null {
  const signals = dropSignals.filter(({ result }) => result === "yes").length;
  const unchecked = dropSignals.filter(isUnchecked);
  if (unchecked.length > 0) {
    const rest = signals === 0 && unchecked.length < dropSignals.length;
    return {
      tag: "Drops not fully checked",
      text: `${uncheckedDropText(unchecked)}${rest ? " None of the others stands out." : ""}`,
    };
  }
  if (signals > 0) {
    return null;
  }
  // An injured player never gets the signal, however many free agents rate better.
  const skipped = dropSignals.some(
    ({ numbers }) =>
      numbers.injury !== null && numbers.betterFreeAgents >= REPORT_CUTOFFS.dropBetterFreeAgents
  );
  return {
    tag: "No one to drop",
    text: `Fewer than ${REPORT_CUTOFFS.dropBetterFreeAgents} free agents rate better than any of your ${skipped ? "healthy " : ""}players.`,
  };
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
