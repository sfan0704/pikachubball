import { describe, expect, it } from "vitest";
import {
  lineOf,
  measured,
  missingLine,
  shootingEfficiency,
  type StatLine,
} from "../../../shared/domain";
import { STAT } from "../../support/builders";

const of = (line: StatLine) => shootingEfficiency({ gamesPlayed: 5, line });
const shots = (pts: number, fga: number, fta: number) => ({
  [STAT.pts]: measured(pts),
  [STAT.fga]: measured(fga),
  [STAT.fta]: measured(fta),
});

describe("shootingEfficiency", () => {
  it("is points over twice the attempts, a free throw counting as 0.44 of one", () => {
    expect(of(lineOf(shots(50, 50, 0)))).toBe(0.5);
    expect(of(lineOf(shots(61, 50, 25)))).toBeCloseTo(0.5);
  });

  it("is null without attempts or with a stat missing, never 0", () => {
    expect(of(lineOf(shots(0, 0, 0)))).toBeNull();
    const { [STAT.fta]: _left, ...withoutFreeThrows } = shots(50, 50, 0);
    expect(of(lineOf(withoutFreeThrows))).toBeNull();
    expect(of(missingLine("didNotPlay"))).toBeNull();
  });
});
