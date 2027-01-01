import { describe, expect, it } from "vitest";
import type { AddBalanceView } from "../../../../shared/api/daily-report";
import {
  addSteps,
  chanceAfterText,
  chanceText,
  noOrderNote,
  shortWinsText,
  tighterLimit,
  usesText,
  winsText,
} from "../../../../client/src/features/report/streaming-text";
import { buildActionsReport, limited, withoutOrder } from "../../../support/daily-report";

const NO_LIMIT: AddBalanceView = { kind: "unlimited" };
const unread = (reason: string): AddBalanceView => ({ kind: "unreadable", reason });

describe("what each number of adds brings", () => {
  const stepsOf = (first: number, ...rest: number[]) => {
    const entry = (winsAdded: number, adds: number, before: number) => ({
      adds,
      winsAdded,
      thisAddBrings: winsAdded - before,
    });
    return addSteps([
      entry(first, 1, 0),
      ...rest.map((gain, at) => entry(gain, at + 2, at === 0 ? first : rest[at - 1])),
    ]).map(({ label, brings, total }) => [label, winsText(brings), winsText(total)]);
  };

  it("keeps a flat middle, which still leads to more", () => {
    expect(stepsOf(0.3684, 0.5144, 0.5144, 0.622)).toEqual([
      ["1", "+0.37", "+0.37"],
      ["2", "+0.15", "+0.51"],
      ["3", "0.00", "+0.51"],
      ["4", "+0.11", "+0.62"],
    ]);
  });

  it("keeps a flat start", () => {
    expect(stepsOf(0.2898, 0.2898, 0.3331, 0.3943).map(([label]) => label)).toEqual([
      "1",
      "2",
      "3",
      "4",
    ]);
  });

  it("folds only a flat end", () => {
    expect(stepsOf(0.3, 0.4, 0.4, 0.4)).toEqual([
      ["1", "+0.30", "+0.30"],
      ["2 to 4", "+0.10", "+0.40"],
    ]);
    expect(stepsOf(0.3, 0.3)).toEqual([["1 to 2", "+0.30", "+0.30"]]);
  });
});

describe("wins and chances in words", () => {
  it("signs wins, and prints one that rounds to nothing without a sign", () => {
    expect([0.364, -0.02, -0.004, 1.05].map(winsText)).toEqual(["+0.36", "−0.02", "0.00", "+1.05"]);
    expect([0.44, -0.02, 0, 1.05].map(shortWinsText)).toEqual(["+.44", "−.02", ".00", "+1.05"]);
  });

  it("calls a settled chance certain only while an added player leaves it alone", () => {
    const lost = { chance: 0, settled: true } as const;
    expect([0, 1, null].map((after) => chanceAfterText(lost, after))).toEqual(["0%", ">99%", "—"]);
  });

  it("never calls a chance certain unless the category is settled", () => {
    expect(
      [0.544, 0.9949, 0.995, 0.9951, 0.005, 0.0049, null].map((chance) => chanceText(chance, false))
    ).toEqual(["54%", "99%", ">99%", ">99%", "1%", "<1%", "—"]);
    expect([1, 0.5, 0].map((chance) => chanceText(chance, true))).toEqual(["100%", "50%", "0%"]);
  });
});

describe("the limit that runs out first", () => {
  it.each([
    ["the week's", limited(2), limited(9), { left: 2, period: "week" }],
    ["the season's", limited(3), limited(1), { left: 1, period: "season" }],
    ["the week's when equal", limited(2), limited(2), { left: 2, period: "week" }],
    ["the season's alone", NO_LIMIT, limited(0), { left: 0, period: "season" }],
    ["neither", NO_LIMIT, NO_LIMIT, { left: null, period: "week" }],
    ["unknown beside a 0", limited(0), unread("cap-missing"), { left: undefined, period: "week" }],
  ] as const)("is %s", (_name, thisWeek, thisSeason, expected) => {
    expect(tighterLimit({ thisWeek, thisSeason })).toEqual(expected);
  });

  it("is compared with a plan only when there are that many adds", () => {
    const week = (left: number | null) => ({ left, period: "week" as const });
    expect(usesText(2, week(3))).toBe("uses 2 of 3 adds");
    expect(usesText(1, week(1))).toBe("uses 1 of 1 add");
    expect(usesText(2, week(null))).toBe("uses 2 adds");
    expect(usesText(1, week(0))).toBe("uses 1 add");
  });
});

describe("why nobody is listed", () => {
  const report = buildActionsReport();
  const noteFor = (reason: Parameters<typeof withoutOrder>[0], more: Partial<typeof report> = {}) =>
    noOrderNote({ ...report, availableThisWeek: withoutOrder(reason), ...more })?.tag;
  const forecastGap = (reason: string) => ({
    categoryChances: { "12": { chance: null, settled: false, reason } },
  });
  const limits = (thisWeek: AddBalanceView) => ({
    addsLeft: { mine: { thisWeek, thisSeason: NO_LIMIT }, theirs: null },
  });

  it("is nothing when there is a list", () => {
    expect(noOrderNote(report)).toBeNull();
  });

  it.each([
    ["Every category is punted", "all-punted", {}],
    ["No night that fits", "no-usable-night", {}],
    ["Nothing left to change", "settled", {}],
    ["Live game not read", "no-forecast", forecastGap("live-game-unreadable")],
    ["Open slots not checked", "no-forecast", forecastGap("schedule-not-read")],
    ["Open slots not checked", "no-forecast", forecastGap("lineup-unknown")],
    ["No forecast", "no-forecast", forecastGap("average-not-read")],
    ["No forecast", "no-forecast", { categoryChances: null }],
    ["Add limit not read", "limit-unreadable", limits(unread("cap-missing"))],
    ["Adds used not read", "limit-unreadable", limits(unread("usage-unread"))],
  ] as const)("says %s", (tag, reason, more) => {
    expect(noteFor(reason, more)).toBe(tag);
  });

  it("tells unknown open slots from none that fit in a week without an opponent", () => {
    const empty = { ...withoutOrder("settled"), order: { kind: "equal-weights" as const } };
    const noteOf = (days: typeof report.openLineupSlots.days) =>
      noOrderNote({ ...report, availableThisWeek: empty, openLineupSlots: { days } })?.tag;
    expect(noteOf(null)).toBe("Open slots not checked");
    expect(noteOf([])).toBe("No night that fits");
  });
});
