import { describe, expect, it } from "vitest";
import { categoryInPlayCheck, REPORT_CUTOFFS, type TeamPace } from "../../../shared/domain";
import { CATEGORY, STAT, type StatName } from "../../support/builders";

const totals = (stats: Partial<Record<StatName, number | null>>) =>
  Object.fromEntries(
    Object.entries(stats).map(([name, value]) => [STAT[name as StatName], value ?? null])
  );

const team = (
  counted: Partial<Record<StatName, number | null>>,
  perGame: Partial<Record<StatName, number | null>>,
  gamesLeft: number | null
): TeamPace => ({ counted: totals(counted), perGame: totals(perGame), gamesLeft });

describe("categoryInPlayCheck", () => {
  it("is in play while the trailing team's pace passes what the other has now", () => {
    const ahead = team({ pts: 500 }, { pts: 12 }, 10);
    const at = (mine: number) =>
      categoryInPlayCheck(CATEGORY.pts, team({ pts: mine }, { pts: 10 }, 10), ahead);

    expect(at(401)).toEqual({
      result: "yes",
      numbers: {
        mine: { now: 401, atPace: 501, gamesLeft: 10 },
        theirs: { now: 500, atPace: 620, gamesLeft: 10 },
      },
    });
    expect(at(400).result).toBe("yes"); // It can still end tied.
    expect(at(399).result).toBe("no");
  });

  it("reads turnovers the other way: the leader's pace can lose it", () => {
    const at = (gamesLeft: number) =>
      categoryInPlayCheck(
        CATEGORY.to,
        team({ to: 30 }, { to: 2 }, gamesLeft),
        team({ to: 41 }, { to: 2 }, 0)
      ).result;

    expect(at(5)).toBe("no");
    expect(at(6)).toBe("yes");
  });

  it("builds a percentage from makes and attempts", () => {
    const mine = team({ fgm: 40, fga: 100 }, { fgm: 6, fga: 10 }, 10);
    const theirs = team({ fgm: 45, fga: 100 }, { fgm: 4.5, fga: 10 }, 10);

    expect(categoryInPlayCheck(CATEGORY.fgPct, mine, theirs)).toMatchObject({
      result: "yes",
      numbers: { mine: { now: 0.4, atPace: 0.5 }, theirs: { now: 0.45, atPace: 0.45 } },
    });
  });

  it("keeps a percentage in play while the gap at pace is within the cut-off", () => {
    // Each team already shoots at its pace, so only the closeness rule can keep it open.
    const at = (gap: number, gamesLeft = 10) =>
      categoryInPlayCheck(
        CATEGORY.fgPct,
        team({ fgm: 60, fga: 100 }, { fgm: 6, fga: 10 }, gamesLeft),
        team({ fgm: 100 * (0.6 - gap), fga: 100 }, { fgm: 10 * (0.6 - gap), fga: 10 }, gamesLeft)
      ).result;

    expect(at(REPORT_CUTOFFS.inPlayPercentageGap)).toBe("yes");
    expect(at(REPORT_CUTOFFS.inPlayPercentageGap + 0.001)).toBe("no");
    expect(at(REPORT_CUTOFFS.inPlayPercentageGap, 0)).toBe("no");
  });

  it("doesn't hold assists over turnovers open for a small gap", () => {
    const mine = team({ ast: 40, to: 20 }, { ast: 4, to: 2 }, 5);
    const theirs = team({ ast: 39, to: 20 }, { ast: 3.9, to: 2 }, 5);

    expect(categoryInPlayCheck(CATEGORY.astTo, mine, theirs).result).toBe("no");
  });

  it("is settled with no games left, even when the averages are unknown", () => {
    const mine = team({ pts: 400 }, {}, 0);

    expect(categoryInPlayCheck(CATEGORY.pts, mine, team({ pts: 401 }, {}, 0)).result).toBe("no");
  });

  it("is in play before the week's first shot", () => {
    const start = team({ fgm: 0, fga: 0 }, { fgm: 4, fga: 9 }, 30);

    expect(categoryInPlayCheck(CATEGORY.fgPct, start, start).result).toBe("yes");
  });

  it("is not checked when a total, an average or the games left is unknown", () => {
    const fine = team({ pts: 400 }, { pts: 10 }, 5);
    const check = (mine: TeamPace) => categoryInPlayCheck(CATEGORY.pts, mine, fine).result;

    expect(check(team({ pts: null }, { pts: 10 }, 5))).toBe("not-checked");
    expect(check(team({ pts: 400 }, {}, 5))).toBe("not-checked");
    expect(check(team({ pts: 400 }, { pts: 10 }, null))).toBe("not-checked");
    expect(categoryInPlayCheck(CATEGORY.mpg, fine, fine).result).toBe("not-checked");
  });
});
