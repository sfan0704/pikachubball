import { describe, expect, it } from "vitest";
import { gameLuck } from "../../../shared/domain/game-luck";
import { normalShare } from "../../../shared/domain/normal-curve";
import type { LeagueCategory } from "../../../shared/domain";
import { CATEGORY } from "../../support/builders";

const counting = (statId: string): LeagueCategory => ({
  statId,
  displayName: statId,
  direction: "higher",
  makeup: { kind: "counting" },
});

describe("gameLuck", () => {
  it.each([
    ["PTS", CATEGORY.pts, 20, 63.69],
    ["AST", CATEGORY.ast, 5, 6.757],
    ["FT% by attempts", CATEGORY.ftPct, 5, 0.893],
    ["3PT% by attempts", CATEGORY.tpPct, 5, 1.116],
    ["A/T by turnovers", CATEGORY.astTo, 2, 11.197],
    ["minutes", counting("2"), 30, 41.62],
    ["offensive rebounds", counting("13"), 2, 2.602],
    ["defensive rebounds", counting("14"), 5, 6.606],
    ["fouls", CATEGORY.pf, 2, 1.898],
  ])("has a measured variance for %s", (_, category, average, variance) => {
    expect(gameLuck(category, average)).toBeCloseTo(variance, 2);
  });

  it("gives a player who never blocks a shot a little luck", () => {
    expect(gameLuck(CATEGORY.blk, 0)).toBeGreaterThan(0);
  });

  it("takes a double-double as yes or no, and a rare count as varying by its average", () => {
    expect(gameLuck(counting("27"), 0.25)).toBeCloseTo(0.1875, 12);
    expect(gameLuck(counting("27"), 1)).toBe(0);
    expect(gameLuck(counting("23"), 0.2)).toBeCloseTo(0.2, 12);
  });
});

describe("normalShare", () => {
  // Published values of the standard normal distribution.
  it.each([
    [0, 0.5],
    [1, 0.841344746068543],
    [-1, 0.158655253931457],
    [1.96, 0.97500210485178],
    [-5, 2.86651571879194e-7],
    [-8, 6.22096057427178e-16],
  ])("at %d is %d", (x, share) => {
    expect(Math.abs(normalShare(x) - share)).toBeLessThan(1e-14);
  });

  it("stays between 0 and 1 however far out", () => {
    expect(normalShare(60)).toBe(1);
    expect(normalShare(-60)).toBe(0);
  });
});
