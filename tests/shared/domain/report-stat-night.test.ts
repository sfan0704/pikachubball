import { describe, expect, it } from "vitest";
import { statNight, type GameStat, type LeagueCategory } from "../../../shared/domain";
import { STANDARD_CATEGORIES } from "../../support/builders";

const only = (statId: string): LeagueCategory[] =>
  STANDARD_CATEGORIES.filter((category) => category.statId === statId);
const night = (statId: string, game: GameStat | undefined, average: number | null) =>
  statNight(only(statId), { [statId]: game }, { [statId]: { value: average } });
const tone = (...args: Parameters<typeof night>) => night(...args).standouts[0]?.tone ?? null;
const shots = (made: number, attempts: number): GameStat => ({
  value: attempts === 0 ? null : made / attempts,
  numerator: made,
  denominator: attempts,
});

const [FG, PTS, REB, BLK, TO] = ["5", "12", "15", "18", "19"];

describe("statNight", () => {
  it("finds a count two usual spreads from the average, either way", () => {
    // 9 a game varies by 3: 15 is exactly two spreads away.
    expect([15, 14, 4, 3].map((value) => tone(REB, { value }, 9))).toEqual([
      "better",
      null,
      null,
      "worse",
    ]);
  });

  it("lets points swing further than single counts", () => {
    // 10 points vary by 5.
    expect([19, 20, 0].map((value) => tone(PTS, { value }, 10))).toEqual([null, "better", "worse"]);
  });

  it("needs a count at least 2 from average, so one block never stands out", () => {
    expect([1, 2, 3].map((value) => tone(BLK, { value }, 0.2))).toEqual([null, null, "better"]);
    expect(tone(BLK, { value: 2 }, 0)).toBe("better");
  });

  it("calls many turnovers worse", () => {
    expect(tone(TO, { value: 7 }, 2)).toBe("worse");
  });

  it("weighs a percentage by its attempts, from 4 of them", () => {
    expect(tone(FG, shots(2, 15), 0.47)).toBe("worse");
    expect(tone(FG, shots(1, 5), 0.47)).toBeNull();
    expect(tone(FG, shots(0, 3), 0.9)).toBeNull();
    expect(tone(FG, shots(0, 4), 0.9)).toBe("worse");
  });

  it("puts the furthest first", () => {
    const { standouts } = statNight(
      STANDARD_CATEGORIES,
      { [REB]: { value: 15 }, [BLK]: { value: 5 } },
      { [REB]: { value: 9 }, [BLK]: { value: 1 } }
    );
    expect(standouts.map(({ category }) => category.statId)).toEqual([BLK, REB]);
  });

  it("tells a missing number from no attempts", () => {
    expect(night(FG, shots(0, 0), 0.47)).toEqual({ standouts: [], complete: true });
    expect(night(FG, { value: 0.2 }, 0.47).complete).toBe(false);
    expect(night(REB, undefined, 9).complete).toBe(false);
    expect(night(REB, { value: null }, 9).complete).toBe(false);
    expect(night(REB, { value: 9 }, null).complete).toBe(false);
  });

  it("leaves out ratios without a usual spread and categories Yahoo can't build", () => {
    const category = (makeup: LeagueCategory["makeup"]): LeagueCategory => ({
      statId: "20",
      displayName: "A/T",
      direction: "higher",
      makeup,
    });
    const none = { standouts: [], complete: true };
    expect(
      statNight([category({ kind: "ratio", topStatId: "16", bottomStatId: "19" })], {}, {})
    ).toEqual(none);
    expect(statNight([category({ kind: "unavailable" })], {}, {})).toEqual(none);
  });
});
