import { describe, expect, it } from "vitest";
import { forecastWith, winsAdded, type WeekForecast } from "../../../shared/domain";
import { expectedGames } from "../../../shared/domain/week-projection";
import { countBefore, runTable } from "../../../shared/domain/stream-runs";
import { finalVariance, forecastOf } from "../../../shared/domain/win-forecast";
import { CATEGORY, STAT } from "../../support/builders";
import { POOL, seasonOf, totalsOf } from "../../support/week-forecast";

/** The made-up category table in docs/reference/available-players-math.md: gap, swing and spread. */
const TABLE = [
  { category: CATEGORY.ast, gap: 3, swing: 15, spread: 2 },
  { category: CATEGORY.tpm, gap: -4, swing: 10, spread: 1 },
  { category: CATEGORY.stl, gap: 9, swing: 6, spread: 0.4 },
];

/** That table as a forecast, with the opponent at 100 in every category. */
function exampleWeek(): WeekForecast {
  const mine = totalsOf({ ast: 103, tpm: 96, stl: 109 });
  const rules = {
    punts: new Set<string>(),
    pool: {
      categories: TABLE.map(({ category }) => category),
      scales: Object.fromEntries(
        TABLE.map(({ category, spread }) => [
          category.statId,
          { rosteredRatio: null, mean: 0, spread },
        ])
      ),
    },
  };
  const categories = Object.fromEntries(
    TABLE.map(({ category, swing }) => [
      category.statId,
      forecastOf(rules, category, mine, { theirs: 100, swing }),
    ])
  );
  return { ...rules, mine, categories, withoutAverage: [], gamesLeft: null };
}

describe("the worked examples in docs/reference/available-players-math.md", () => {
  const week = exampleWeek();

  it("gives the variance example's 32.69", () => {
    const games = expectedGames(seasonOf({ ast: 5 }, 25), 3);
    expect(finalVariance(totalsOf({}), [games], CATEGORY.ast)).toBeCloseTo(32.69, 1);
  });

  it.each([
    ["AST", STAT.ast, 0.579, 0.1307],
    ["3PM", STAT.tpm, 0.345, 0.0923],
    ["STL", STAT.stl, 0.933, 0.0216],
  ])("gives the three-category example's chance and weight in %s", (_, statId, chance, weight) => {
    const category = week.categories[statId];
    expect(category.kind === "forecast" && category.chance).toBeCloseTo(chance, 3);
    expect(category.kind === "forecast" && category.weight).toBeCloseTo(weight, 4);
  });

  it("recomputes the free-throw gap from 86 makes on 110 attempts at fixed swing", () => {
    const mine = totalsOf({ ftm: 80, fta: 100 });
    const rules = { pool: { ...POOL, categories: [CATEGORY.ftPct] }, punts: new Set<string>() };
    const before = forecastOf(rules, CATEGORY.ftPct, mine, { theirs: 0.78, swing: 0.03 });
    const week = { mine, withoutAverage: [], gamesLeft: null };
    const start = { ...rules, ...week, categories: { [STAT.ftPct]: before } };
    const added = totalsOf({ ftm: 6, fta: 10 });
    const after = forecastWith(start, added).categories[STAT.ftPct];
    expect(after).toMatchObject({ kind: "forecast", mine: 86 / 110, swing: 0.03 });
    expect(after.kind === "forecast" && after.gap).toBeCloseTo(0.00181818, 8);
    expect(winsAdded(start, added)).toBeLessThan(0);
    expect(winsAdded(start, totalsOf({}))).toBe(0);
  });

  it("adds the player's own nights and the later adds up to the total", () => {
    const own = totalsOf({ ast: 6, tpm: 1, stl: 1 });
    const later = totalsOf({ ast: 1, tpm: 4, stl: 1 });
    const whole = totalsOf({ ast: 7, tpm: 5, stl: 2 });
    const afterOwn = forecastWith(week, own).categories[STAT.ast];
    const afterAll = forecastWith(week, whole).categories[STAT.ast];
    expect(afterAll.kind === "forecast" && afterAll.chance).toBeCloseTo(0.748, 3);
    const before = week.categories[STAT.ast];
    expect(
      afterOwn.kind === "forecast" && before.kind === "forecast" && afterOwn.chance - before.chance
    ).toBeCloseTo(0.146, 3);
    expect(winsAdded(week, own)).toBeCloseTo(0.203, 3);
    expect(winsAdded(forecastWith(week, own), later)).toBeCloseTo(0.194, 3);
    expect(winsAdded(week, whole)).toBeCloseTo(0.397, 3);
  });

  it("gives the flat step, then the gain, of the three open nights", () => {
    const plays = [
      [true, false, true],
      [false, true, false],
      [false, false, true],
    ];
    const { total } = runTable([0.1, 0.1, 0.1], plays.map(countBefore), 3, 3);
    expect(total.map(([best]) => Number(best.toFixed(9)))).toEqual([0, 0.2, 0.2, 0.3]);
  });
});
