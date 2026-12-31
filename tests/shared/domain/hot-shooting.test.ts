import { describe, expect, it } from "vitest";
import { isShootingHot } from "../../../shared/domain";

const form = (gamesPlayed: number, shootingEfficiency: number | null) => ({
  gamesPlayed,
  shootingEfficiency,
});

describe("hot shooting", () => {
  it("is 0.03 points a shot above the season, over at least 4 games", () => {
    expect(isShootingHot(form(20, 1.1), form(4, 1.13))).toBe(true);
    expect(isShootingHot(form(20, 1.1), form(4, 1.12))).toBe(false);
    expect(isShootingHot(form(20, 1.1), form(3, 1.5))).toBe(false);
  });

  it("isn't known without both periods' shooting", () => {
    expect(isShootingHot(form(20, null), form(5, 1.2))).toBeNull();
    expect(isShootingHot(form(20, 1.1), form(5, null))).toBeNull();
  });
});
