/** How the page words this week's order: adds, category wins, chances, and why there is no order. */
import type { AddsLeftView, CategoryChance, WeekOrder } from "@shared/api/daily-report";
import { UNAVAILABLE } from "@/features/league/categories";
import { countText, type Note } from "./report-text";
import type { WeekReport } from "./week-report";

type Streaming = Extract<WeekOrder, { kind: "streaming" }>;

/** One line of what adds bring: how many, what the last one brings, and all of them together. */
export interface AddStep {
  readonly label: string;
  readonly brings: number;
  readonly total: number;
}

/** Totals closer than this are the same; anything smaller is float noise. */
const SAME = 1e-6;

/** One entry for each number of adds. Only a flat end is folded, as "2 to 4": a flat middle still leads to more. */
export function addSteps(winsByAdds: Streaming["winsByAdds"]): AddStep[] {
  const most = winsByAdds[winsByAdds.length - 1];
  const last = winsByAdds.findIndex(({ winsAdded }) => most.winsAdded - winsAdded < SAME);
  return winsByAdds.slice(0, last + 1).map(({ adds, winsAdded, thisAddBrings }, at) => ({
    label: at === last && adds < most.adds ? `${adds} to ${most.adds}` : String(adds),
    brings: thisAddBrings,
    total: winsAdded,
  }));
}

/** "+0.36", "−0.02", "0.00". */
export function winsText(wins: number): string {
  const size = Math.abs(wins).toFixed(2);
  return Number(size) === 0 ? size : `${wins > 0 ? "+" : "−"}${size}`;
}

/** The same without the leading zero, for the narrow column: "+.44". */
export function shortWinsText(wins: number): string {
  return winsText(wins).replace(/0(?=\.)/, "");
}

/** "54%". A chance that isn't certain never reads as 0% or 100%: ">99%", "<1%". */
export function chanceText(chance: number | null, settled: boolean): string {
  if (chance === null) {
    return UNAVAILABLE;
  }
  if (!settled && chance >= 0.995) {
    return ">99%";
  }
  if (!settled && chance < 0.005) {
    return "<1%";
  }
  return `${Math.round(chance * 100)}%`;
}

/** A category's chance once a player is added. They still have games to play, so a chance they move is never certain. */
export function chanceAfterText(now: CategoryChance, after: number | null): string {
  return chanceText(after, now.settled && after === now.chance);
}

/** What is left under a team's limits, by the one that runs out first. */
export interface AddsLeft {
  /** Null when there is no limit; undefined when a limit couldn't be read. */
  readonly left: number | null | undefined;
  readonly period: "week" | "season";
}

/** The tighter of the week's and the season's limits; the week's when they are equal. */
export function tighterLimit({ thisWeek, thisSeason }: AddsLeftView): AddsLeft {
  if (thisWeek.kind === "unreadable" || thisSeason.kind === "unreadable") {
    return { left: undefined, period: "week" };
  }
  const week = thisWeek.kind === "limited" ? thisWeek.left : null;
  const season = thisSeason.kind === "limited" ? thisSeason.left : null;
  return season !== null && (week === null || season < week)
    ? { left: season, period: "season" }
    : { left: week, period: "week" };
}

/** "uses 1 of 2 adds"; without a number to compare with, "uses 1 add". */
export function usesText(planned: number, { left }: AddsLeft): string {
  return left === null || left === undefined || left < planned
    ? `uses ${countText(planned, "add")}`
    : `uses ${planned} of ${countText(left, "add")}`;
}

const SEASON_WORKS = "Rest of season still works.";

const SLOTS_UNKNOWN: Note = {
  tag: "Open slots not checked",
  text: `The NBA schedule or a lineup slot is missing for this week, so this list is empty. ${SEASON_WORKS}`,
};

const NO_FORECAST: Note = {
  tag: "No forecast",
  text: `Yahoo didn't send the totals or averages needed to tell where your categories are heading, so this list is empty. ${SEASON_WORKS}`,
};

/** Why no category has a chance, by the report's reason; any other is a missing total or average. */
const FORECAST_NOTES: Readonly<Record<string, Note>> = {
  "live-game-unreadable": {
    tag: "Live game not read",
    text: `Yahoo's game clock couldn't be read, so this list is empty for now. ${SEASON_WORKS}`,
  },
  "schedule-not-read": SLOTS_UNKNOWN,
  "lineup-unknown": SLOTS_UNKNOWN,
};

const ORDER_NOTES = {
  "all-punted": { tag: "Every category is punted", text: "There is nothing left to rank by." },
  "no-usable-night": {
    tag: "No night that fits",
    text: "No available player has a game left that fits one of your open slots.",
  },
  settled: {
    tag: "Nothing left to change",
    text: "No available player can change a category this week.",
  },
} as const satisfies Record<string, Note>;

/** Which part of the limit is missing: the league's cap, or the user's count against it. */
function limitNote({ thisWeek, thisSeason }: AddsLeftView): Note {
  const noCap = [thisWeek, thisSeason].some(
    (balance) => balance.kind === "unreadable" && balance.reason.startsWith("cap-")
  );
  return {
    tag: noCap ? "Add limit not read" : "Adds used not read",
    text: `Yahoo didn't send ${noCap ? "this league's add limit" : "how many adds you've used"}, so this list is empty. ${SEASON_WORKS}`,
  };
}

function forecastNote(chances: readonly CategoryChance[]): Note {
  const known = chances.flatMap(({ reason }) => FORECAST_NOTES[reason ?? ""] ?? []);
  return known[0] ?? NO_FORECAST;
}

/** Why nobody is listed for this week; null when there is a list. */
export function noOrderNote({
  availableThisWeek: { order, players },
  openLineupSlots,
  categoryChances,
  addsLeft,
}: Pick<
  WeekReport,
  "availableThisWeek" | "openLineupSlots" | "categoryChances" | "addsLeft"
>): Note | null {
  if (order.kind !== "none") {
    const empty = openLineupSlots.days === null ? SLOTS_UNKNOWN : ORDER_NOTES["no-usable-night"];
    return players.length === 0 ? empty : null;
  }
  switch (order.reason) {
    case "limit-unreadable":
      return limitNote(addsLeft.mine);
    case "no-forecast":
      return forecastNote(Object.values(categoryChances ?? {}));
    default:
      return ORDER_NOTES[order.reason];
  }
}
