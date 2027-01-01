import { describe, expect, it } from "vitest";
import {
  forecastWeek,
  type CategoryForecast,
  type WeekForecast,
  type WeekSnapshot,
} from "../../../shared/domain";
import { categoryWeight, winChance } from "../../../shared/domain/win-forecast";
import { CATEGORY, STANDARD_CATEGORIES, STAT } from "../../support/builders";
import { buildSnapshot, POOL, snapshotPlayer, totalsOf } from "../../support/week-forecast";

type Forecast = Extract<CategoryForecast, { kind: "forecast" }>;

function known(forecast: WeekForecast, statId: string): Forecast {
  const category = forecast.categories[statId];
  if (category.kind !== "forecast") {
    throw new Error(`${statId}: ${category.reason}`);
  }
  return category;
}

const FT = CATEGORY.ftPct.statId;
const snapshot = buildSnapshot();
/** The same week with every game played. */
const finished = (mine: Parameters<typeof totalsOf>[0], theirs: typeof mine): WeekSnapshot => ({
  ...snapshot,
  mine: { counted: totalsOf(mine), players: [snapshotPlayer()] },
  theirs: { counted: totalsOf(theirs), players: [] },
});

describe("forecastWeek", () => {
  // Gap, swing and chance from the historical replay's own code (FAN-247's replay.py) on these made-up players.
  it.each([
    ["3PTM", STAT.tpm, -4.057845, 4.286529, 0.171908],
    ["PTS", STAT.pts, 19.891057, 24.19944, 0.794451],
    ["REB", STAT.reb, 9.404734, 9.299575, 0.844065],
    ["AST", STAT.ast, 11.022888, 8.175032, 0.911229],
    ["ST", STAT.stl, 4.395999, 2.992848, 0.929061],
    ["BLK", STAT.blk, 4.458685, 2.386858, 0.96912],
    ["TO", STAT.to, -2.997471, 4.5914, 0.256928],
    ["FG%", STAT.fgPct, 0.014043, 0.021352, 0.744627],
    ["FT%", STAT.ftPct, -0.076437, 0.041387, 0.03238],
  ])("matches the historical replay in %s", (_, statId, gap, swing, chance) => {
    const category = known(forecastWeek(snapshot), statId);
    expect(category.gap).toBeCloseTo(gap, 5);
    expect(category.swing).toBeCloseTo(swing, 5);
    expect(category.chance).toBeCloseTo(chance, 5);
  });

  it("gives both teams chances that add up to one", () => {
    const [ours, other] = [
      snapshot,
      { ...snapshot, mine: snapshot.theirs, theirs: snapshot.mine },
    ].map(forecastWeek);
    for (const { statId } of STANDARD_CATEGORIES) {
      expect(known(ours, statId).chance + known(other, statId).chance).toBeCloseTo(1, 12);
    }
  });

  it("gives a punt no weight and changes nothing else", () => {
    const plain = forecastWeek(snapshot);
    const punted = forecastWeek({ ...snapshot, punts: new Set([STAT.to]) });
    expect(known(plain, STAT.to).weight).toBeGreaterThan(0);
    expect(known(punted, STAT.to)).toEqual({ ...known(plain, STAT.to), weight: 0 });
    expect(known(punted, STAT.pts)).toEqual(known(plain, STAT.pts));
  });

  it("is certain once nothing is left to play, a tie counting as half", () => {
    const forecast = forecastWeek(
      finished(
        { pts: 101, reb: 40, ast: 20, to: 9, fta: 10, ftm: 8, fga: 9, fgm: 3 },
        { pts: 100, reb: 40, ast: 21, to: 10, fta: 5, ftm: 4, fga: 9, fgm: 4 }
      )
    );
    const chances = [STAT.pts, STAT.reb, STAT.ast, STAT.to, STAT.ftPct, STAT.fgPct].map(
      (statId) => known(forecast, statId).chance
    );
    expect(chances).toEqual([1, 0.5, 0, 1, 0.5, 0]);
    expect(known(forecast, STAT.reb)).toMatchObject({ swing: 0, weight: 0, settled: true });
  });

  it("has no forecast for a percentage without attempts, an unknown stat or a category it can't build", () => {
    const categories = [CATEGORY.ftPct, CATEGORY.pts, CATEGORY.reb, CATEGORY.mpg];
    const week = finished({ pts: 10 }, { pts: 10, ftm: 1, fta: 1 });
    const forecast = forecastWeek({
      ...week,
      pool: { ...POOL, categories },
      mine: { ...week.mine, counted: { ...week.mine.counted, [STAT.reb]: null } },
    });
    expect(forecast.categories).toMatchObject({
      [FT]: { kind: "unavailable", reason: "no-attempts" },
      [STAT.pts]: { kind: "forecast", chance: 0.5 },
      [STAT.reb]: { kind: "unavailable", reason: "stat-unknown" },
      [STAT.mpg]: { kind: "unavailable", reason: "category-not-built" },
    });
  });

  it("has no forecast at all when either team's games can't be told", () => {
    const unread = { counted: {}, players: [snapshotPlayer({ dates: null })] };
    for (const side of ["mine", "theirs"]) {
      const forecast = forecastWeek({ ...snapshot, [side]: unread });
      expect(new Set(Object.values(forecast.categories).map((c) => JSON.stringify(c)))).toEqual(
        new Set([JSON.stringify({ kind: "unavailable", reason: "schedule-not-read" })])
      );
    }
  });

  it("has no weight where rostered players give no spread", () => {
    const pool = { ...POOL, scales: { ...POOL.scales, [STAT.pts]: null } };
    expect(known(forecastWeek({ ...snapshot, pool }), STAT.pts).weight).toBeNull();
  });
});

describe("the December 31 week", () => {
  // Projected finals, swing and player spread from the design's measured week, punting FG% and TO.
  const WEEK: readonly (readonly [string, number, number, number, number])[] = [
    ["FT%", 0.76949, 0.76589, 0.03204, 0.00218],
    ["3PM", 65.97389, 69.59929, 9.50321, 0.982],
    ["PTS", 637.12342, 621.14006, 53.96563, 6.162],
    ["REB", 226.95522, 174.5928, 20.82425, 2.372],
    ["AST", 148.23697, 145.11383, 16.34828, 2.004],
    ["STL", 41.70875, 32.2822, 6.57183, 0.395],
    ["BLK", 22.88433, 8.72303, 4.46049, 0.496],
  ];
  const rows = WEEK.map(([name, mine, theirs, swing, spread]) => ({
    name,
    chance: winChance(mine - theirs, swing),
    weight: categoryWeight(mine - theirs, swing, spread),
  }));
  const all = rows.reduce((sum, { weight }) => sum + weight, 0);

  it.each([
    ["AST", 0.58, 0.29],
    ["PTS", 0.62, 0.26],
    ["3PM", 0.35, 0.23],
    ["FT%", 0.54, 0.16],
    ["STL", 0.92, 0.05],
    ["REB", 0.99, 0.01],
    ["BLK", 1, 0],
  ])(
    "gives %s its chance and share of the weight, to the nearest percent",
    (name, chance, share) => {
      const row = rows.find((candidate) => candidate.name === name);
      expect(Math.round((row?.chance ?? 0) * 100)).toBe(Math.round(chance * 100));
      expect(Math.round(((row?.weight ?? 0) / all) * 100)).toBe(Math.round(share * 100));
    }
  );
});
