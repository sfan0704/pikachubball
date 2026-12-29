import { describe, expect, it } from "vitest";
import {
  judgeProjections,
  lineOf,
  measured,
  missingLine,
  SMALL_SAMPLE_GAMES,
  type Baselines,
  type GamePrediction,
  type JudgedGame,
  type LeagueCategory,
  type PeriodTotals,
  type StatLine,
} from "../../../shared/domain";

const POINTS: LeagueCategory = {
  statId: "12",
  displayName: "PTS",
  direction: "higher",
  makeup: { kind: "counting" },
};
const FG: LeagueCategory = {
  statId: "5",
  displayName: "FG%",
  direction: "higher",
  makeup: { kind: "ratio", topStatId: "4", bottomStatId: "3" },
};
const THREE_PCT: LeagueCategory = {
  statId: "11",
  displayName: "3PT%",
  direction: "higher",
  makeup: { kind: "ratio", topStatId: "10", bottomStatId: "9" },
};
const CATEGORIES = [POINTS, FG, THREE_PCT];

const NO_BASELINES: Baselines = { seasonToDate: null, recent: null };

const totals = (gamesPlayed: number, stats: Record<string, number>): PeriodTotals => ({
  gamesPlayed,
  line: lineOf(Object.fromEntries(Object.entries(stats).map(([id, v]) => [id, measured(v)]))),
});

const actual = (stats: Record<string, number>): StatLine =>
  lineOf(Object.fromEntries(Object.entries(stats).map(([id, v]) => [id, measured(v)])));

const projected = (
  stats: Record<string, number>,
  injury: string | null = null
): GamePrediction => ({
  kind: "projected",
  line: { minutes: stats["2"] ?? 30, injury, stats },
});

const judged = (
  playerKey: string,
  date: string,
  prediction: GamePrediction,
  line: StatLine,
  baselines: Baselines = NO_BASELINES
): JudgedGame => ({ playerKey, date, prediction, actual: line, baselines });

describe("judgeProjections", () => {
  it("scores counting stats by mean absolute error and bias, per game", () => {
    const result = judgeProjections(
      [
        judged("p1", "2026-12-01", projected({ "2": 30, "12": 20 }), actual({ "2": 32, "12": 25 })),
        judged("p2", "2026-12-01", projected({ "2": 20, "12": 10 }), actual({ "2": 18, "12": 7 })),
      ],
      [POINTS]
    );
    expect(result.scoredGames).toBe(2);
    expect(result.categories[0]).toEqual({
      kind: "counting",
      statId: "12",
      accuracy: {
        games: 2,
        meanAbsoluteError: 4,
        bias: -1,
        versusSeasonAverage: null,
        versusRecentAverage: null,
      },
    });
    expect(result.minutes.meanAbsoluteError).toBe(2);
    expect(result.minutes.bias).toBe(0);
  });

  it("divides its error by each baseline's over only the games that baseline has", () => {
    const withBoth: Baselines = {
      seasonToDate: totals(10, { "12": 150 }),
      recent: totals(5, { "12": 100 }),
    };
    const result = judgeProjections(
      [
        // Projection off by 2; season average 15 off by 3; last-10 average 20 off by 2.
        judged("p1", "2026-12-01", projected({ "12": 20 }), actual({ "12": 18 }), withBoth),
        // Off by 10, with no baselines: in the error, not in the comparisons.
        judged("p1", "2026-12-03", projected({ "12": 30 }), actual({ "12": 20 })),
      ],
      [POINTS]
    );
    const category = result.categories[0];
    expect(category.kind === "counting" && category.accuracy).toEqual({
      games: 2,
      meanAbsoluteError: 6,
      bias: 6,
      versusSeasonAverage: {
        games: 1,
        baselineMeanAbsoluteError: 3,
        projectionMeanAbsoluteError: 2,
        errorRatio: 2 / 3,
      },
      versusRecentAverage: {
        games: 1,
        baselineMeanAbsoluteError: 2,
        projectionMeanAbsoluteError: 2,
        errorRatio: 1,
      },
    });
  });

  it("judges percentages on makes and attempts and sums them, never averaging percentages", () => {
    const result = judgeProjections(
      [
        judged("p1", "2026-12-01", projected({ "4": 8, "3": 16 }), actual({ "4": 1, "3": 2 })),
        judged("p2", "2026-12-01", projected({ "4": 2, "3": 4 }), actual({ "4": 9, "3": 10 })),
      ],
      CATEGORIES
    );
    const fg = result.categories[1];
    expect(fg.kind).toBe("ratio");
    if (fg.kind !== "ratio") return;
    expect(fg.projectedRatio).toBe(0.5);
    // 10 of 12, where averaging 50% and 90% would say 70%.
    expect(fg.actualRatio).toBeCloseTo(10 / 12);
    expect(fg.numerator.meanAbsoluteError).toBe(7);
    expect(fg.denominator.bias).toBe(4);
  });

  it("marks a category the source doesn't project", () => {
    const result = judgeProjections(
      [judged("p1", "2026-12-01", projected({ "10": 2 }), actual({ "10": 3, "9": 6 }))],
      [THREE_PCT]
    );
    expect(result.categories).toEqual([{ kind: "not-projected", statId: "11" }]);
  });

  it("counts a projected game the player sat out apart, by injury word, never as zeros", () => {
    const result = judgeProjections(
      [
        judged(
          "p1",
          "2026-12-01",
          projected({ "12": 20 }, "Questionable"),
          missingLine("didNotPlay")
        ),
        judged("p2", "2026-12-01", projected({ "12": 10 }, "Questionable"), actual({ "12": 10 })),
        judged("p3", "2026-12-01", projected({ "12": 15 }), actual({ "12": 15 })),
      ],
      [POINTS]
    );
    expect(result.scoredGames).toBe(2);
    const points = result.categories[0];
    expect(points.kind === "counting" && points.accuracy.meanAbsoluteError).toBe(0);
    expect(result.didNotPlay).toEqual({
      games: 1,
      rate: 1 / 3,
      byInjury: [
        { injury: "Questionable", projectedGames: 2, didNotPlay: 1, rate: 0.5 },
        { injury: null, projectedGames: 1, didNotPlay: 0, rate: 0 },
      ],
      list: [{ playerKey: "p1", date: "2026-12-01", injury: "Questionable" }],
    });
  });

  it("lists games played without a projection to play, and dates with no saved file", () => {
    const result = judgeProjections(
      [
        judged(
          "p1",
          "2026-12-01",
          { kind: "unprojected", reason: "zero-minutes" },
          actual({ "12": 4 })
        ),
        judged(
          "p2",
          "2026-12-01",
          { kind: "unprojected", reason: "unmatched" },
          missingLine("didNotPlay")
        ),
        judged("p1", "2026-11-30", { kind: "no-snapshot" }, actual({ "12": 9 })),
        judged("p2", "2026-11-29", { kind: "no-snapshot" }, actual({ "12": 9 })),
      ],
      [POINTS]
    );
    expect(result.unprojected).toEqual([
      { playerKey: "p1", date: "2026-12-01", reason: "zero-minutes" },
    ]);
    expect(result.datesWithoutSnapshot).toEqual(["2026-11-29", "2026-11-30"]);
    expect(result.scoredGames).toBe(0);
    expect(result.didNotPlay.rate).toBeNull();
    expect(result.minutes.meanAbsoluteError).toBeNull();
  });

  it(`flags fewer than ${SMALL_SAMPLE_GAMES} scored games as a small sample`, () => {
    const games = Array.from({ length: SMALL_SAMPLE_GAMES }, (_, index) =>
      judged(`p${index}`, "2026-12-01", projected({ "12": 1 }), actual({ "12": 1 }))
    );
    expect(judgeProjections(games.slice(1), [POINTS]).smallSample).toBe(true);
    expect(judgeProjections(games, [POINTS]).smallSample).toBe(false);
  });

  it("has no error ratio when the baseline was never wrong", () => {
    const exact: Baselines = { seasonToDate: totals(1, { "12": 18 }), recent: null };
    const result = judgeProjections(
      [judged("p1", "2026-12-01", projected({ "12": 20 }), actual({ "12": 18 }), exact)],
      [POINTS]
    );
    const points = result.categories[0];
    expect(
      points.kind === "counting" && points.accuracy.versusSeasonAverage?.errorRatio
    ).toBeNull();
  });
});
