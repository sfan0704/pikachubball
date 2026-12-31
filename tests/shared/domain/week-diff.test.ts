import { describe, expect, it } from "vitest";
import { weekDiff, type CountedGame, type PeriodTotals } from "../../../shared/domain";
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
const NOBODY = { counted: [], ahead: [] };
const USUAL = { pts: 20, fgm: 8, fga: 16, to: 2 };

describe("why a team is ahead or behind", () => {
  it("splits the difference into games played and how players did, which add up", () => {
    const mine = { counted: [played({ ...USUAL, pts: 32 }, USUAL)], ahead: [] };
    const theirs = { counted: [played(USUAL, USUAL), played(USUAL, USUAL)], ahead: [] };
    expect(weekDiff(mine, theirs, STANDARD_CATEGORIES)[STAT.pts]).toMatchObject({
      total: -8,
      fromGames: -20,
      fromPlay: 12,
      result: "loss",
    });
  });

  it("combines a percentage by attempts, and prints rows that still add up", () => {
    const mine = { counted: [played({ fgm: 7, fga: 12 }, USUAL)], ahead: [] };
    const theirs = { counted: [played({ fgm: 8, fga: 19 }, USUAL)], ahead: [] };
    const { total, fromGames, fromPlay } = weekDiff(mine, theirs, STANDARD_CATEGORIES)[STAT.fgPct];
    // .583 against .421.
    expect([total, fromGames, fromPlay]).toEqual([0.162, 0, 0.162]);
  });

  it("counts fewer turnovers as ahead", () => {
    const mine = { counted: [played({ to: 1 }, USUAL)], ahead: [] };
    const theirs = { counted: [played({ to: 4 }, USUAL)], ahead: [] };
    expect(weekDiff(mine, theirs, STANDARD_CATEGORIES)[STAT.to]).toMatchObject({
      total: -3,
      result: "win",
    });
  });

  it("takes a player without an average as playing to it", () => {
    const mine = { counted: [played({ pts: 30 }, null)], ahead: [] };
    const theirs = { counted: [played({ pts: 20 }, USUAL)], ahead: [] };
    expect(weekDiff(mine, theirs, STANDARD_CATEGORIES)[STAT.pts]).toMatchObject({
      fromGames: 10,
      fromPlay: 0,
    });
  });
});

describe("where the week is heading", () => {
  const ahead = (line: Averages, games: number) => ({ baseline: average(line), games });

  it("adds each starter's average for the games left", () => {
    const mine = { counted: [played(USUAL, USUAL)], ahead: [ahead(USUAL, 3)] };
    const theirs = { counted: [played(USUAL, USUAL)], ahead: [ahead(USUAL, 1)] };
    expect(weekDiff(mine, theirs, STANDARD_CATEGORIES)[STAT.pts]).toMatchObject({
      total: 0,
      result: "tie",
      toCome: 40,
      final: 40,
      finalResult: "win",
      decided: true,
    });
  });

  it("calls a close finish open, and a level one a tie", () => {
    const points = (line: Averages) =>
      weekDiff(
        { counted: [], ahead: [ahead(line, 3)] },
        { counted: [], ahead: [ahead(USUAL, 3)] },
        STANDARD_CATEGORIES
      )[STAT.pts];
    expect(points({ pts: 22 })).toMatchObject({ final: 6, finalResult: "win", decided: false });
    // An average ahead by less than half a point prints as level.
    expect(points({ pts: 20.1 })).toMatchObject({ final: 0, finalResult: "tie", decided: false });
  });

  it("settles a percentage once no attempts are left", () => {
    const mine = { counted: [played({ fgm: 7, fga: 12 }, USUAL)], ahead: [] };
    const theirs = { counted: [played({ fgm: 6, fga: 12 }, USUAL)], ahead: [] };
    const shooting = (left: number) =>
      weekDiff({ ...mine, ahead: [ahead(USUAL, left)] }, theirs, STANDARD_CATEGORIES)[STAT.fgPct];
    expect([shooting(0).decided, shooting(2).decided]).toEqual([true, false]);
  });

  it("judges a live game only for what is left of it", () => {
    const mine = { counted: [played({ pts: 6 }, USUAL, true)], ahead: [] };
    expect(
      weekDiff(mine, { counted: [played({ pts: 0 }, USUAL)], ahead: [] }, STANDARD_CATEGORIES)[
        STAT.pts
      ]
    ).toMatchObject({ total: 6, fromPlay: 20, toCome: 14, final: 20 });
  });

  it("adds nothing for a starter without an average", () => {
    const mine = { counted: [played(USUAL, USUAL)], ahead: [{ baseline: null, games: 4 }] };
    const theirs = { counted: [played(USUAL, USUAL)], ahead: [] };
    expect(weekDiff(mine, theirs, STANDARD_CATEGORIES)[STAT.pts].toCome).toBe(0);
  });

  it("knows nothing before either team has played or has a game left", () => {
    const diff = weekDiff(NOBODY, NOBODY, EIGHT_CATEGORIES);
    expect(Object.keys(diff)).toHaveLength(8);
    expect(diff[EIGHT_CATEGORIES[0].statId]).toMatchObject({ total: null, result: "unavailable" });
  });
});
