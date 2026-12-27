import { describe, expect, it } from "vitest";
import {
  addTotals,
  lineOf,
  measured,
  missingLine,
  projectedTotals,
  type LeagueCategory,
} from "@shared/domain";

const CATEGORIES: LeagueCategory[] = [
  { statId: "12", displayName: "PTS", direction: "higher", makeup: { kind: "counting" } },
  {
    statId: "5",
    displayName: "FG%",
    direction: "higher",
    makeup: { kind: "ratio", topStatId: "4", bottomStatId: "3" },
  },
  {
    statId: "11",
    displayName: "3PT%",
    direction: "higher",
    makeup: { kind: "ratio", topStatId: "10", bottomStatId: "9" },
  },
];

function line(stats: Record<string, number>) {
  return lineOf(Object.fromEntries(Object.entries(stats).map(([id, v]) => [id, measured(v)])));
}

describe("projectedTotals", () => {
  it("sums each part stat, with any line's missing stat unknown", () => {
    const totals = projectedTotals(
      [line({ "12": 10, "4": 4, "3": 9, "10": 1 }), line({ "12": 5.5, "4": 2, "3": 3, "10": 2 })],
      CATEGORIES
    );
    expect(totals).toEqual({ "12": 15.5, "4": 6, "3": 12, "10": 3, "9": null });
  });

  it("is 0 for every part with no lines: nothing is left to add", () => {
    expect(projectedTotals([], CATEGORIES)).toEqual({ "12": 0, "4": 0, "3": 0, "10": 0, "9": 0 });
  });

  it("treats a line with no game as unknown, never 0", () => {
    expect(projectedTotals([missingLine("noGame")], CATEGORIES)["12"]).toBeNull();
  });
});

describe("addTotals", () => {
  it("adds stat by stat, unknown on either side staying unknown", () => {
    expect(addTotals({ "12": 50, "4": 20, "3": null }, { "12": 15, "4": 6, "9": 3 })).toEqual({
      "12": 65,
      "4": 26,
      "3": null,
      "9": null,
    });
  });
});
