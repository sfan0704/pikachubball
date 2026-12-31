import { describe, expect, it } from "vitest";
import {
  lineOf,
  measured,
  missingLine,
  REPORT_CUTOFFS as CUT,
  sellHighSignal,
  type PeriodTotals,
} from "../../../shared/domain";
import { CATEGORY, STANDARD_CATEGORIES, STAT, type StatName } from "../../support/builders";

/** Per-game stats of an ordinary player; true shooting is 0.5 exactly. */
const ORDINARY = {
  fga: 10,
  fgm: 4,
  fta: 0,
  ftm: 0,
  tpm: 2,
  pts: 10,
  reb: 5,
  ast: 4,
  stl: 1,
  blk: 1,
  to: 2,
};
type PerGame = Partial<Record<StatName | "min", number>>;

/** Totals over some games of the given per-game stats. */
function period(gamesPlayed: number, perGame: PerGame = {}, leftOut: StatName[] = []) {
  const { min = 30, ...stats } = { ...ORDINARY, ...perGame };
  const byId = Object.entries(stats)
    .filter(([name]) => !leftOut.includes(name as StatName))
    .map(([name, value]) => [STAT[name as StatName], measured(value * gamesPlayed)]);
  return {
    gamesPlayed,
    line: lineOf({ ...Object.fromEntries(byId), "2": measured(min * gamesPlayed) }),
  } satisfies PeriodTotals;
}

const SEASON = period(30);
/** Hot shooting: PTS, 3PTM and FG% well above season at the same shots and minutes. */
const HOT = { fgm: 5, tpm: 3, pts: 13 };
const signal = (last14: PeriodTotals, categories = STANDARD_CATEGORIES) =>
  sellHighSignal({ season: SEASON, last14 }, categories);

describe("sellHighSignal", () => {
  it("is yes for a hot shooting run with flat minutes, with the numbers behind it", () => {
    expect(signal(period(5, HOT))).toEqual({
      result: "yes",
      numbers: {
        last14Games: 5,
        wellAbove: ["5", "10", "12"],
        wellBelow: [],
        unknown: [],
        seasonMinutes: 30,
        last14Minutes: 30,
        seasonShooting: 0.5,
        last14Shooting: 0.65,
      },
    });
  });

  it("needs the cut-off's number of recent games", () => {
    expect(signal(period(CUT.recentMinGames, HOT)).result).toBe("yes");
    expect(signal(period(CUT.recentMinGames - 1, HOT)).result).toBe("not-checked");
    expect(signal({ gamesPlayed: 0, line: missingLine("didNotPlay") }).result).toBe("not-checked");
  });

  it("needs minutes closer to season than the cut-off", () => {
    const at = (gap: number) => signal(period(5, { ...HOT, min: 30 + gap })).result;

    expect(at(CUT.sellHighFlatMinutes - 0.1)).toBe("yes");
    expect(at(CUT.sellHighFlatMinutes)).toBe("no");
    expect(at(-CUT.sellHighFlatMinutes)).toBe("no");
  });

  it("needs the net number of categories well above season", () => {
    const { fgPct, tpm, pts, reb, stl } = CATEGORY;
    const three = [fgPct, tpm, pts];

    expect(CUT.sellHighNetCategories).toBe(three.length);
    expect(signal(period(5, HOT), three).result).toBe("yes");
    expect(signal(period(5, HOT), [tpm, pts, stl]).result).toBe("no");
    // One category well below season takes one off the count.
    expect(signal(period(5, { ...HOT, reb: 3 }), [...three, reb]).result).toBe("no");
  });

  it("needs shooting efficiency up by the cut-off", () => {
    // At 10 shots a game true shooting is points / 20; threes, FG% and steals carry the count.
    const { fgPct, tpm, stl } = CATEGORY;
    const at = (gain: number) =>
      signal(period(5, { fgm: 5, tpm: 3, stl: 2, pts: 10 + 20 * gain }), [fgPct, tpm, stl]).result;

    expect(at(CUT.sellHighShootingGain)).toBe("yes");
    expect(at(CUT.sellHighShootingGain - 0.001)).toBe("no");
  });

  it("needs the cut-off's share of the gain to come from scoring", () => {
    const hotAndMore = period(5, { ...HOT, reb: 8, ast: 6, stl: 2 });
    const { tpm, pts, reb, ast, stl } = CATEGORY;

    expect(signal(hotAndMore, [tpm, pts, reb, ast]).result).toBe("yes");
    expect(signal(hotAndMore, [tpm, pts, reb, ast, stl]).result).toBe("no");
  });

  it("is not checked when missing data could change the answer, and no when it couldn't", () => {
    const { fgPct, pts, tpm, reb } = CATEGORY;
    const withoutThrees = period(5, HOT, ["tpm"]);

    expect(signal(withoutThrees, [fgPct, pts, tpm])).toMatchObject({
      result: "not-checked",
      numbers: { unknown: ["10"] },
    });
    expect(signal(withoutThrees, [pts, tpm, reb]).result).toBe("no");
    expect(signal(period(5, HOT, ["fta"]), [fgPct, pts, tpm]).result).toBe("not-checked");
  });

  it("counts a ratio with no attempts as no gain, not as missing", () => {
    // Nobody shot a free throw, so FT% has no value in either period.
    expect(signal(period(5, HOT)).numbers.unknown).toEqual([]);
  });

  it("leaves out a category the app can't build", () => {
    expect(
      signal(period(5, HOT), [CATEGORY.fgPct, CATEGORY.pts, CATEGORY.tpm, CATEGORY.mpg]).result
    ).toBe("yes");
  });
});
