import { describe, expect, it } from "vitest";
import { topShares, type PeriodTotals } from "../../../shared/domain";
import { buildStatLine, STANDARD_CATEGORIES, STAT, type TestLine } from "../../support/builders";

/** Players by number, each with ten games. */
const pool = (lines: readonly TestLine[]) =>
  new Map<string, PeriodTotals>(
    lines.map((line, index) => [`${index}`, { gamesPlayed: 10, line: buildStatLine(line) }])
  );

const shades = (lines: readonly TestLine[], statId: string) =>
  [...topShares(pool(lines), STANDARD_CATEGORIES).values()].map((stats) => stats[statId].shade);

describe("the best of the available players", () => {
  it("marks the top tenth dark and the rest of the top quarter light", () => {
    const lines = Array.from({ length: 20 }, (_, index) => ({ pts: 200 - index * 10 }));
    expect(shades(lines, STAT.pts)).toEqual([
      2,
      2,
      1,
      1,
      1,
      ...Array.from({ length: 15 }, () => 0),
    ]);
  });

  it("never marks a category that rewards less, or a 0", () => {
    expect(shades([{ to: 1 }, { to: 30 }], STAT.to)).toEqual([0, 0]);
    expect(shades([{ blk: 0 }, { blk: 0 }], STAT.blk)).toEqual([0, 0]);
  });

  it("compares a percentage only on enough attempts, and shows those attempts per game", () => {
    const lines = [
      { fgm: 9, fga: 10 },
      { fgm: 50, fga: 100 },
      { fgm: 40, fga: 100 },
    ];
    expect(shades(lines, STAT.fgPct)).toEqual([0, 2, 0]);
    const [first] = topShares(pool(lines), STANDARD_CATEGORIES).values();
    expect(first[STAT.fgPct].value).toBeCloseTo(0.9);
    expect(first[STAT.fga]).toEqual({ value: 1, shade: 0 });
  });
});
