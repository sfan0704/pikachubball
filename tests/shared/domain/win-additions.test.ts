import { describe, expect, it } from "vitest";
import {
  addedTotals,
  addTotals,
  forecastWeek,
  forecastWith,
  gameStrengths,
  gameValue,
  winsAdded,
  type WeekForecast,
} from "../../../shared/domain";
import { CATEGORY, STANDARD_CATEGORIES, STAT } from "../../support/builders";
import {
  AVERAGES,
  buildSnapshot,
  POOL,
  seasonOf,
  snapshotPlayer,
  totalsOf,
} from "../../support/week-forecast";

const PUNTS: ReadonlySet<string> = new Set([STAT.to, STAT.fgPct]);
const forecast = forecastWeek(buildSnapshot({ punts: PUNTS }));
const wing = seasonOf(AVERAGES.wing, 30);
const big = seasonOf(AVERAGES.big, 30);
const added = (season: typeof wing, games: number) =>
  addedTotals(STANDARD_CATEGORIES, season, games);

function chanceOf(week: WeekForecast, statId: string): number {
  const category = week.categories[statId];
  return category.kind === "forecast" ? category.chance : NaN;
}

/** A week with nothing left to play. */
const finished = (mine: Parameters<typeof totalsOf>[0], theirs: typeof mine, punts = PUNTS) =>
  forecastWeek(
    buildSnapshot({
      punts,
      mine: { counted: totalsOf(mine), players: [snapshotPlayer()] },
      theirs: { counted: totalsOf(theirs), players: [] },
    })
  );

describe("winsAdded", () => {
  it("applies the 90% play rate once", () => {
    expect(added(wing, 2)[STAT.pts]).toBeCloseTo(16 * 2 * 0.9, 12);
  });

  // From the historical replay's own code (FAN-247's replay.py) on the same made-up week.
  it.each([
    ["one game of a wing", added(wing, 1), 0.522005],
    ["two games of a big", added(big, 2), 0.418129],
  ])("matches the historical replay for %s", (_, totals, wins) => {
    expect(winsAdded(forecast, totals)).toBeCloseTo(wins, 5);
  });

  it("is the sum of the unpunted changes the breakdown shows, losses included", () => {
    const totals = added(big, 2);
    const after = forecastWith(forecast, totals);
    const changes = STANDARD_CATEGORIES.filter(({ statId }) => !PUNTS.has(statId)).map(
      ({ statId }) => chanceOf(after, statId) - chanceOf(forecast, statId)
    );
    expect(winsAdded(forecast, totals)).toBeCloseTo(
      changes.reduce((sum, change) => sum + change, 0),
      12
    );
    // A big who makes half his free throws, and turnovers: both chances fall.
    expect(chanceOf(after, STAT.ftPct)).toBeLessThan(chanceOf(forecast, STAT.ftPct));
    expect(chanceOf(after, STAT.to)).toBeLessThan(chanceOf(forecast, STAT.to));
  });

  it("can be negative when all a player brings is turnovers", () => {
    const week = forecastWeek(buildSnapshot());
    expect(winsAdded(week, totalsOf({ to: 5 }))).toBeLessThan(0);
  });

  it("gives the same numbers in any order and leaves the baseline as it was", () => {
    const [a, b] = [added(wing, 1), added(big, 2)];
    const first = [winsAdded(forecast, a), winsAdded(forecast, b)];
    expect([winsAdded(forecast, b), winsAdded(forecast, a)]).toEqual([...first].reverse());
    const together = forecastWith(forecastWith(forecast, a), b);
    const reversed = forecastWith(forecastWith(forecast, b), a);
    const atOnce = winsAdded(forecast, addTotals(a, b)) ?? NaN;
    const total = (week: WeekForecast) =>
      STANDARD_CATEGORIES.filter(({ statId }) => !PUNTS.has(statId)).reduce(
        (sum, { statId }) => sum + chanceOf(week, statId) - chanceOf(forecast, statId),
        0
      );
    expect(total(together)).toBeCloseTo(atOnce, 12);
    expect(total(reversed)).toBeCloseTo(atOnce, 12);
    expect(forecast).toEqual(forecastWeek(buildSnapshot({ punts: PUNTS })));
  });

  it("works a percentage out from makes and attempts", () => {
    const week = finished({ ftm: 80, fta: 100 }, { ftm: 78, fta: 100 });
    const after = forecastWith(week, totalsOf({ ftm: 6, fta: 10 }));
    expect(after.categories[STAT.ftPct]).toMatchObject({ mine: 86 / 110, chance: 1 });
    expect(forecastWith(week, totalsOf({})).categories).toEqual(week.categories);
    // The same 60% on more attempts costs more.
    const more = forecastWith(week, totalsOf({ ftm: 12, fta: 20 }));
    expect(more.categories[STAT.ftPct]).toMatchObject({ mine: 92 / 120, chance: 0 });
  });

  it("adds half a win from a certain tie to a certain win", () => {
    const only = new Set<string>(STANDARD_CATEGORIES.map(({ statId }) => statId));
    only.delete(STAT.blk);
    const week = finished({ blk: 5 }, { blk: 5 }, only);
    expect(winsAdded(week, totalsOf({ blk: 1 }))).toBe(0.5);
    expect(winsAdded(week, totalsOf({}))).toBe(0);
  });

  it("leaves out a category without a forecast, before and after", () => {
    // My team has no free throws; the added ones can't be compared with a chance that wasn't there.
    const week = finished({ pts: 1 }, { ftm: 1, fta: 2 });
    const totals = totalsOf({ ftm: 2, fta: 2 });
    expect(winsAdded(week, totals)).toBe(0);
    expect(forecastWith(week, totals).categories[STAT.ftPct].kind).toBe("unavailable");
  });

  it("is unknown when the player lacks a stat that counts, not one that is punted", () => {
    expect(winsAdded(forecast, { ...added(wing, 1), [STAT.pts]: null })).toBeNull();
    expect(winsAdded(forecast, { ...added(wing, 1), [STAT.to]: null })).not.toBeNull();
    expect(added(seasonOf({}, 0), 1)[STAT.pts]).toBeNull();
  });
});

describe("gameValue", () => {
  it("measures one game from an empty slot, percentages against the team's projected rate", () => {
    const strengths = gameStrengths(forecast, wing);
    expect(strengths[STAT.pts]).toBeCloseTo(16 / 6.162, 9);
    expect(strengths[STAT.to]).toBeCloseTo(-2 / 0.832, 9);
    const mine = forecast.categories[STAT.ftPct];
    const rate = mine.kind === "forecast" ? mine.mine : NaN;
    expect(strengths[STAT.ftPct]).toBeCloseTo((2 - rate * 2.5) / 0.336, 9);
  });

  it("averages the strengths by weight, so a punt and a settled category count for nothing", () => {
    const only = new Set<string>(STANDARD_CATEGORIES.map(({ statId }) => statId));
    only.delete(STAT.pts);
    const week = forecastWeek(buildSnapshot({ punts: only }));
    expect(gameValue(week, wing)).toBeCloseTo(16 / 6.162, 9);
    expect(gameValue(finished({ pts: 1 }, {}), wing)).toBeNull();
  });

  it("changes what it looks for once an addition has closed a category", () => {
    // Enough assists to settle them: the passer is then worth less than before.
    const passer = seasonOf({ ast: 9 }, 30);
    const before = gameValue(forecast, passer) ?? NaN;
    const after = gameValue(forecastWith(forecast, totalsOf({ ast: 40 })), passer) ?? NaN;
    expect(after).toBeLessThan(before);
  });

  it("is unknown when a weighted category is, and skips one with no spread", () => {
    const [CATEGORIES, scales] = [
      [CATEGORY.pts, CATEGORY.reb],
      { ...POOL.scales, [STAT.reb]: null },
    ];
    const week = forecastWeek(buildSnapshot({ pool: { categories: CATEGORIES, scales } }));
    expect(gameValue(week, wing)).toBeCloseTo(16 / 6.162, 9);
    expect(gameValue(forecast, seasonOf({}, 0))).toBeNull();
  });
});
