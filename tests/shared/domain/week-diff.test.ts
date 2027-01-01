import { describe, expect, it } from "vitest";
import {
  weekDiff,
  type CountedGame,
  type LeagueCategory,
  type PeriodTotals,
} from "../../../shared/domain";
import {
  buildStatLine,
  EIGHT_CATEGORIES,
  STANDARD_CATEGORIES,
  STAT,
  type TestLine,
} from "../../support/builders";

type Averages = Partial<Record<keyof TestLine, number>>;

/** Ten games that average the line. */
const average = (line: Averages): PeriodTotals => ({
  gamesPlayed: 10,
  line: buildStatLine(
    Object.fromEntries(Object.entries(line).map(([stat, value]) => [stat, value * 10]))
  ),
});
const played = (line: TestLine, baseline: Averages | null, live = false): CountedGame => ({
  line: buildStatLine(line),
  baseline: baseline === null ? null : average(baseline),
  live,
});

/** A forecast where every category ends with these finals. */
function heading(
  { mine = 0, theirs = 0, swing = 1 } = {},
  categories: readonly LeagueCategory[] = STANDARD_CATEGORIES
): Parameters<typeof weekDiff>[2] {
  const forecastOf = ({ direction }: LeagueCategory) => ({
    kind: "forecast" as const,
    mine,
    theirs,
    gap: direction === "higher" ? mine - theirs : theirs - mine,
    swing,
    chance: 0.5,
    weight: 1,
    settled: false,
  });
  return {
    pool: { categories, scales: {} },
    categories: Object.fromEntries(categories.map((one) => [one.statId, forecastOf(one)])),
  };
}
const USUAL = { pts: 20, fgm: 8, fga: 16, to: 2 };

describe("why a team is ahead or behind", () => {
  it("splits the difference into games played and how players did, which add up", () => {
    const mine = [played({ ...USUAL, pts: 32 }, USUAL)];
    const theirs = [played(USUAL, USUAL), played(USUAL, USUAL)];
    expect(weekDiff(mine, theirs, heading())[STAT.pts]).toMatchObject({
      total: -8,
      fromGames: -20,
      fromPlay: 12,
      result: "loss",
    });
  });

  it("combines a percentage by attempts, and prints rows that still add up", () => {
    const mine = [played({ fgm: 7, fga: 12 }, USUAL)];
    const theirs = [played({ fgm: 8, fga: 19 }, USUAL)];
    const { total, fromGames, fromPlay } = weekDiff(mine, theirs, heading())[STAT.fgPct];
    // .583 against .421.
    expect([total, fromGames, fromPlay]).toEqual([0.162, 0, 0.162]);
  });

  it("counts fewer turnovers as ahead", () => {
    const mine = [played({ to: 1 }, USUAL)];
    const theirs = [played({ to: 4 }, USUAL)];
    expect(weekDiff(mine, theirs, heading())[STAT.to]).toMatchObject({
      total: -3,
      result: "win",
    });
  });

  it("takes a player without an average as playing to it", () => {
    const mine = [played({ pts: 30 }, null)];
    const theirs = [played({ pts: 20 }, USUAL)];
    expect(weekDiff(mine, theirs, heading())[STAT.pts]).toMatchObject({
      fromGames: 10,
      fromPlay: 0,
    });
  });
});

describe("where the week is heading", () => {
  const level = [played(USUAL, USUAL)];

  it("ends where the forecast does, and the games left make up the rest", () => {
    const diff = weekDiff(level, level, heading({ mine: 140.3, theirs: 99.9, swing: 20 }));
    expect(diff[STAT.pts]).toMatchObject({
      total: 0,
      result: "tie",
      toCome: 40,
      final: 40,
      finalResult: "win",
      decided: true,
    });
    // More turnovers lose.
    expect(diff[STAT.to]).toMatchObject({ final: 40, finalResult: "loss", decided: true });
  });

  it("calls a final within one and a half swings open, and one that prints as level a tie", () => {
    const points = (mine: number, swing: number) =>
      weekDiff(level, level, heading({ mine, swing }))[STAT.pts];
    expect(points(15, 10)).toMatchObject({ final: 15, decided: true });
    expect(points(14.9, 10)).toMatchObject({ final: 15, finalResult: "win", decided: false });
    expect(points(0.3, 0)).toMatchObject({ final: 0, finalResult: "tie", decided: false });
  });

  it("judges a live game only once it is over", () => {
    const live = [played({ pts: 6 }, USUAL, true)];
    expect(weekDiff(live, [played({ pts: 0 }, { pts: 0 })], heading())[STAT.pts]).toMatchObject({
      total: 6,
      fromGames: 6,
      fromPlay: 0,
    });
  });

  it("has no final without a forecast, and no total before anyone has played", () => {
    const { pool } = heading({}, EIGHT_CATEGORIES);
    const reason = "live-game-unreadable" as const;
    const categories = Object.fromEntries(
      EIGHT_CATEGORIES.map(({ statId }) => [statId, { kind: "unavailable" as const, reason }])
    );
    const diff = weekDiff([], [], { pool, categories });
    expect(Object.keys(diff)).toHaveLength(8);
    expect(diff[EIGHT_CATEGORIES[0].statId]).toEqual({
      total: null,
      fromGames: null,
      fromPlay: null,
      toCome: null,
      final: null,
      result: "unavailable",
      finalResult: "unavailable",
      decided: false,
    });
  });
});
