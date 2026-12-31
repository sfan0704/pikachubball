import { describe, expect, it } from "vitest";
import {
  addDays,
  attemptsShownWith,
  recentBaseline,
  unusualGame,
  type LeagueCategory,
  type LoggedGame,
} from "../../../shared/domain";
import { gameVariance, makesVariance } from "../../../shared/domain/usual-swing";
import { buildStatLine, STANDARD_CATEGORIES, STAT, type TestLine } from "../../support/builders";

const DAY = "2027-02-10";

/** `count` finished games of one line, the last `from` days before the day. */
const games = (count: number, line: TestLine, from = 1): LoggedGame[] =>
  Array.from({ length: count }, (_, index) => ({
    date: addDays(DAY, -from - index),
    state: { kind: "final" },
    line: buildStatLine(line),
  }));

const USUAL: TestLine = { min: 30, fgm: 6, fga: 12, ftm: 2, fta: 3, pts: 15, reb: 5, to: 2 };

const compare = (line: TestLine, categories: readonly LeagueCategory[] = STANDARD_CATEGORIES) => {
  const baseline = recentBaseline(games(10, USUAL), DAY);
  if (baseline === null) {
    throw new Error("Ten games give an average");
  }
  return unusualGame(buildStatLine({ ...USUAL, ...line }), baseline, categories);
};

describe("a player's average before a game", () => {
  it("is their last 30 days, without the game's own day", () => {
    const log = [
      ...games(6, { pts: 20 }),
      ...games(4, { pts: 5 }, 31),
      { ...games(1, { pts: 60 })[0], date: DAY },
    ];
    const baseline = recentBaseline(log, DAY);
    expect(baseline?.gamesPlayed).toBe(6);
    expect(baseline?.line.stats[STAT.pts]).toEqual({ kind: "value", value: 120 });
  });

  it("is every game before with under 6 in 30 days, and nothing with under 3", () => {
    expect(recentBaseline([...games(5, USUAL), ...games(4, USUAL, 40)], DAY)?.gamesPlayed).toBe(9);
    expect(recentBaseline(games(2, USUAL), DAY)).toBeNull();
  });
});

describe("an unusual game", () => {
  it("is light from 1.5 standard deviations of one game and dark from 2", () => {
    // 15 points usually swing by 6.4 a game.
    expect(Math.sqrt(gameVariance(STAT.pts, 15))).toBeCloseTo(6.39, 2);
    const points = (pts: number) => compare({ pts }).stats[STAT.pts];
    expect(points(15)).toEqual({ difference: 0, shade: 0 });
    expect(points(24)).toEqual({ difference: 9, shade: 0 });
    expect(points(25)).toEqual({ difference: 10, shade: 1 });
    expect(points(28)).toEqual({ difference: 13, shade: 2 });
    expect(points(5)).toEqual({ difference: -10, shade: 1 });
    expect(compare({ min: 22 }).stats["2"].shade).toBe(1);
  });

  it("judges accuracy and volume apart", () => {
    const cold = compare({ fgm: 2, fga: 12 });
    expect(cold.stats[STAT.fgPct].difference).toBeCloseTo(-1 / 3);
    expect([cold.stats[STAT.fgPct].shade, cold.stats[STAT.fga].shade]).toEqual([2, 0]);
    const busy = compare({ fgm: 11, fga: 22 });
    expect([busy.stats[STAT.fgPct].shade, busy.stats[STAT.fga].shade]).toEqual([0, 2]);
  });

  it("never marks a percentage on under 4 attempts, or an unknown one", () => {
    expect(compare({ ftm: 0, fta: 3 }).stats[STAT.ftPct].shade).toBe(0);
    expect(compare({ ftm: 0, fta: 0 }).stats[STAT.ftPct]).toEqual({ difference: null, shade: 0 });
  });

  it("adds up only what stands out", () => {
    expect(compare({ pts: 20 }).unusualness).toBe(0);
    expect(compare({ pts: 28 }).unusualness).toBeCloseTo(13 / 6.39, 1);
    expect(compare({ pts: 28, reb: 12 }).unusualness).toBeGreaterThan(4);
  });
});

describe("how much a stat swings", () => {
  it("takes an unmeasured count as typical, and a rare one as still possible", () => {
    expect(gameVariance("27", 2)).toBeCloseTo(2.14);
    expect(gameVariance(STAT.blk, 0)).toBe(gameVariance(STAT.blk, 0.3));
    expect(gameVariance("2", 10)).toBe(gameVariance("2", 22));
  });

  it("never takes a shooter as certain", () => {
    expect(makesVariance(1, 10)).toBeCloseTo(0.475);
    expect(makesVariance(0.5, 10)).toBe(2.5);
  });
});

describe("the attempts with a percentage", () => {
  it("are left out when the league counts them, and for anything else", () => {
    const [fieldGoals] = STANDARD_CATEGORIES;
    const attempts: LeagueCategory = {
      statId: STAT.fga,
      displayName: "FGA",
      direction: "higher",
      makeup: { kind: "counting" },
    };
    expect(attemptsShownWith(fieldGoals, STANDARD_CATEGORIES)).toBe(STAT.fga);
    expect(attemptsShownWith(fieldGoals, [fieldGoals, attempts])).toBeNull();
    expect(attemptsShownWith(attempts, STANDARD_CATEGORIES)).toBeNull();
  });
});
