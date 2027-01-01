import {
  forecastWeek,
  openNights,
  type AddBalances,
  type StreamCandidate,
  type StreamingInput,
  type WeekSnapshot,
} from "../../shared/domain";
import { AVERAGES, buildSnapshot, seasonOf } from "./week-forecast";
import { STAT } from "./builders";

/** The two categories the made-up team gives up. */
export const PUNTS: ReadonlySet<string> = new Set([STAT.to, STAT.fgPct]);

/** A season at a share of one of the made-up players' averages. */
export function shareOf(player: keyof typeof AVERAGES, share: number) {
  const average = Object.entries(AVERAGES[player]).map(([stat, value]) => [stat, value * share]);
  return seasonOf(Object.fromEntries(average), 20);
}

/** A healthy free agent who fits the open slots, unless told otherwise. */
export function candidate(overrides: Partial<StreamCandidate> = {}): StreamCandidate {
  return {
    playerKey: "466.p.1",
    positions: ["G"],
    designation: null,
    season: shareOf("wing", 0.5),
    dates: [],
    clearsOn: null,
    ...overrides,
  };
}

/** A weekly balance with this many adds left and no season limit. */
export function addsLeftThisWeek(left: number): AddBalances {
  return {
    weekly: { kind: "limited", cap: 7, used: 7 - left, left },
    season: { kind: "unlimited" },
  };
}

/** What a test changes: the week both teams are in, or any other input. */
export type StreamingOverrides = Partial<StreamingInput> & { readonly snapshot?: WeekSnapshot };

/** The made-up close week with nobody to add, in a league where adds count the same day. */
export function buildStreaming({
  snapshot = buildSnapshot({ punts: PUNTS }),
  ...overrides
}: StreamingOverrides = {}): StreamingInput {
  return {
    forecast: forecastWeek(snapshot),
    nights: openNights(snapshot),
    candidates: [],
    balances: addsLeftThisWeek(3),
    rules: { addsCountSameDay: true, waivers: { type: null, days: 1, usesFaab: null } },
    ...overrides,
  };
}
