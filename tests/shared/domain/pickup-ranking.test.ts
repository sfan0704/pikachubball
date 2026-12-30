import { describe, expect, it } from "vitest";
import {
  holdScores,
  lineOf,
  measured,
  missingLine,
  playerScore,
  rankHolds,
  rankStreams,
  scoringPool,
  streamScores,
  type LeagueCategory,
  type PlayerPeriod,
} from "../../../shared/domain";
import { CATEGORY, STANDARD_CATEGORIES } from "../../support/builders";

const FG = CATEGORY.fgPct;
const PTS = CATEGORY.pts;
const TO = CATEGORY.to;

const counting = (statId: string, displayName: string): LeagueCategory => ({
  statId,
  displayName,
  direction: "higher",
  makeup: { kind: "counting" },
});

/** The nine standard categories plus 3PT%, A/T, offensive rebounds and double-doubles. */
const THIRTEEN_CATEGORIES: readonly LeagueCategory[] = [
  ...STANDARD_CATEGORIES,
  CATEGORY.tpPct,
  CATEGORY.astTo,
  counting("13", "OREB"),
  counting("27", "DD"),
];

const NO_PUNTS: ReadonlySet<string> = new Set();
const ids = (categories: readonly LeagueCategory[]) => categories.map(({ statId }) => statId);
const keys = (rows: readonly { playerKey: string }[]) => rows.map(({ playerKey }) => playerKey);

/** A player whose stats are given per game, over the given games. */
function player(
  playerKey: string,
  perGame: Readonly<Record<string, number>>,
  gamesPlayed = 10
): PlayerPeriod {
  const stats = Object.entries(perGame).map(
    ([statId, value]) => [statId, measured(value * gamesPlayed)] as const
  );
  return { playerKey, period: { gamesPlayed, line: lineOf(Object.fromEntries(stats)) } };
}

/** Per-game stats every category here can be built from. */
const AVERAGE: Readonly<Record<string, number>> = {
  "3": 10,
  "4": 5,
  "6": 4,
  "7": 3,
  "9": 5,
  "10": 2,
  "12": 15,
  "13": 1,
  "15": 6,
  "16": 4,
  "17": 1,
  "18": 1,
  "19": 2,
  "27": 0.25,
};

const FACTORS = [0.9, 0.95, 1, 1.05, 1.1];

/** Rostered players spread around AVERAGE in every stat, makes staying below attempts. */
const ROSTERED: readonly PlayerPeriod[] = FACTORS.map((_, index) =>
  player(
    `r${index}`,
    Object.fromEntries(
      Object.entries(AVERAGE).map(([statId, value], position) => [
        statId,
        // Shifted per stat, so the ratios differ between players too.
        value * FACTORS[(index + position) % FACTORS.length],
      ])
    )
  )
);

describe("scoring against rostered players", () => {
  it("scores standard deviations from the rostered average", () => {
    // Points 10 and 20: average 15, standard deviation 5.
    const pool = scoringPool([PTS], [player("a", { "12": 10 }), player("b", { "12": 20 })]);
    const candidate = player("c", { "12": 25 }).period;
    expect(holdScores(pool, candidate)).toEqual({ "12": 2 });
    expect(streamScores(pool, candidate)).toEqual({ "12": 5 });
  });

  it("scores averages, so games played don't matter", () => {
    const pool = scoringPool([PTS], [player("a", { "12": 10 }), player("b", { "12": 20 }, 40)]);
    expect(holdScores(pool, player("c", { "12": 25 }, 3).period)).toEqual({ "12": 2 });
  });

  it("counts fewer turnovers as better", () => {
    const pool = scoringPool([TO], [player("a", { "19": 1 }), player("b", { "19": 3 })]);
    expect(holdScores(pool, player("few", { "19": 1 }).period)).toEqual({ "19": 1 });
    expect(holdScores(pool, player("many", { "19": 4 }).period)).toEqual({ "19": -2 });
    expect(streamScores(pool, player("many", { "19": 4 }).period)).toEqual({ "19": -4 });
  });

  it("weighs a percentage by attempts", () => {
    // Together 10 of 20: 50%. Their makes above that are +2 and -2, so one deviation is 2.
    const pool = scoringPool(
      [FG],
      [player("a", { "3": 10, "4": 7 }), player("b", { "3": 10, "4": 3 })]
    );
    expect(pool.scales[FG.statId]?.rosteredRatio).toBe(0.5);
    expect(holdScores(pool, player("few", { "3": 2, "4": 1.2 }).period)).toEqual({ "5": 0.1 });
    expect(holdScores(pool, player("many", { "3": 20, "4": 12 }).period)).toEqual({ "5": 1 });
  });

  it("takes no attempts as no effect, since nothing is missing", () => {
    const pool = scoringPool(
      [FG],
      [player("a", { "3": 10, "4": 7 }), player("b", { "3": 10, "4": 3 })]
    );
    expect(streamScores(pool, player("none", { "3": 0, "4": 0 }).period)).toEqual({ "5": 0 });
  });

  it("leaves unknown rostered values out of the average instead of counting them as 0", () => {
    const known = [player("a", { "12": 10 }), player("b", { "12": 20 })];
    const satOut = { playerKey: "c", period: { gamesPlayed: 0, line: missingLine("didNotPlay") } };
    const pool = scoringPool([PTS], [...known, player("d", { "15": 5 }), satOut]);
    expect(pool).toEqual(scoringPool([PTS], known));
  });
});

describe.each([
  { name: "9 categories", categories: STANDARD_CATEGORIES },
  { name: "13 categories", categories: THIRTEEN_CATEGORIES },
])("the rankings with $name", ({ categories }) => {
  const pool = scoringPool(categories, ROSTERED);
  const allInPlay = new Set(ids(categories));
  const scorer = player("scorer", { ...AVERAGE, "12": 28 });
  const blocker = player("blocker", { ...AVERAGE, "18": 1.5, "12": 12 });
  const average = player("average", AVERAGE);
  const candidates = [average, blocker, scorer];
  const games = new Map([
    ["scorer", 1],
    ["blocker", 2],
    ["average", 4],
  ]);

  it("ranks holds over every category without punts", () => {
    const { ranked, countedCategories, unscoredCategories } = rankHolds(pool, candidates, NO_PUNTS);
    expect(keys(ranked)).toEqual(["scorer", "blocker", "average"]);
    expect(ranked.map(({ rank }) => rank)).toEqual([1, 2, 3]);
    expect(countedCategories).toEqual(ids(categories));
    expect(unscoredCategories).toEqual([]);
  });

  it("leaves a punt out of the hold score only", () => {
    const all = rankHolds(pool, [scorer], NO_PUNTS).ranked[0];
    const { ranked } = rankHolds(pool, candidates, new Set([PTS.statId]));
    expect(keys(ranked)).toEqual(["blocker", "average", "scorer"]);
    const punted = ranked[2];
    expect(punted.categoryScores).toEqual(all.categoryScores);
    expect(Object.keys(punted.categoryScores).sort()).toEqual(ids(categories).sort());
    const counted = ids(categories).filter((statId) => statId !== PTS.statId);
    const total = counted.reduce((sum, id) => sum + (punted.categoryScores[id] ?? NaN), 0);
    expect(punted.score).toBeCloseTo(total / counted.length, 6);
  });

  it("ranks streams by what each game adds times the games that fit", () => {
    const { ranked } = rankStreams(pool, candidates, NO_PUNTS, {
      categoriesInPlay: allInPlay,
      openSlotGames: games,
    });
    expect(keys(ranked)).toEqual(["average", "blocker", "scorer"]);
    for (const row of ranked) {
      const total = Object.values(row.categoryScores).reduce<number>((a, b) => a + (b ?? NaN), 0);
      expect(row.score).toBeCloseTo((total / categories.length) * row.games, 6);
      expect(Object.keys(row.categoryScores).sort()).toEqual(ids(categories).sort());
    }
  });

  it("counts only categories in play that aren't punted for streams", () => {
    const week = {
      categoriesInPlay: new Set([PTS.statId, CATEGORY.blk.statId]),
      openSlotGames: new Map(keys(candidates).map((key) => [key, 1])),
    };
    expect(rankStreams(pool, candidates, NO_PUNTS, week).countedCategories).toEqual(["12", "18"]);
    const punted = rankStreams(pool, candidates, new Set([PTS.statId]), week);
    expect(punted.countedCategories).toEqual(["18"]);
    expect(keys(punted.ranked)).toEqual(["blocker", "average", "scorer"]);
    expect(punted.ranked.map(({ rank }) => rank)).toEqual([1, 2, 2]);
  });

  it("gives the same result whatever order the players arrive in", () => {
    const week = { categoriesInPlay: allInPlay, openSlotGames: games };
    const reversedPool = scoringPool(categories, [...ROSTERED].reverse());
    const reversed = [...candidates].reverse();
    expect(rankHolds(reversedPool, reversed, NO_PUNTS)).toEqual(
      rankHolds(pool, candidates, NO_PUNTS)
    );
    expect(rankStreams(reversedPool, reversed, NO_PUNTS, week)).toEqual(
      rankStreams(pool, candidates, NO_PUNTS, week)
    );
  });
});

describe("a streamer below the rostered average", () => {
  const pool = scoringPool([PTS], [player("a", { "12": 10 }), player("b", { "12": 20 })]);
  const twins = [player("one", { "12": 8 }), player("three", { "12": 8 })];

  it("gains from extra games in a slot that would sit empty", () => {
    const { ranked } = rankStreams(pool, twins, NO_PUNTS, {
      categoriesInPlay: new Set([PTS.statId]),
      openSlotGames: new Map([
        ["one", 1],
        ["three", 3],
      ]),
    });
    expect(ranked.map(({ playerKey, score }) => [playerKey, score])).toEqual([
      ["three", 4.8],
      ["one", 1.6],
    ]);
  });
});

describe("playerScore", () => {
  const pool = scoringPool(
    [PTS, TO],
    [player("a", { "12": 10, "19": 1 }), player("b", { "12": 20, "19": 3 })]
  );
  const { period } = player("c", { "12": 30, "19": 3 });

  it("is the mean category score, the one holds rank by", () => {
    // Points 3 deviations better, turnovers 1 worse.
    expect(playerScore(pool, period, NO_PUNTS)).toBe(1);
    expect(playerScore(pool, period, new Set([TO.statId]))).toBe(3);
    expect(
      rankHolds(pool, [{ playerKey: "c", period }], NO_PUNTS).ranked.map(({ score }) => score)
    ).toEqual([1]);
  });

  it("is unknown when a counted category is, or when none counts", () => {
    const pointsOnly = player("d", { "12": 30 }).period;
    expect(playerScore(pool, pointsOnly, NO_PUNTS)).toBeNull();
    expect(playerScore(pool, pointsOnly, new Set([TO.statId]))).toBe(3);
    expect(playerScore(pool, period, new Set([PTS.statId, TO.statId]))).toBeNull();
  });
});

describe("ties", () => {
  it("share a rank and list by player key, even when the averages differ by float noise", () => {
    const pool = scoringPool([PTS], [player("a", { "12": 10 }), player("b", { "12": 20 })]);
    const tied = [
      player("p3", { "12": 5 }),
      player("p2", { "12": 0.1 + 0.2 }),
      player("p1", { "12": 0.3 }),
    ];
    const rows = rankHolds(pool, tied, NO_PUNTS).ranked;
    expect(rows.map(({ playerKey, rank }) => [playerKey, rank])).toEqual([
      ["p3", 1],
      ["p1", 2],
      ["p2", 2],
    ]);
  });
});

describe("missing data", () => {
  const pool = scoringPool(
    [PTS, TO],
    [player("a", { "12": 10, "19": 1 }), player("b", { "12": 20, "19": 3 })]
  );
  const full = player("full", { "12": 5, "19": 2 });
  const noTurnovers = player("noTurnovers", { "12": 30 });
  const satOut = {
    playerKey: "satOut",
    period: { gamesPlayed: 0, line: missingLine("didNotPlay") },
  };

  it("leaves a player with an unknown category out of the ranking and says which", () => {
    const { ranked, unranked } = rankHolds(pool, [satOut, noTurnovers, full], NO_PUNTS);
    expect(keys(ranked)).toEqual(["full"]);
    expect(unranked).toEqual([
      { playerKey: "noTurnovers", reason: "missing-categories", missingCategories: ["19"] },
      { playerKey: "satOut", reason: "no-games-played", missingCategories: ["12", "19"] },
    ]);
  });

  it("still ranks the player when the unknown category is punted, showing it as unknown", () => {
    const { ranked } = rankHolds(pool, [noTurnovers, full], new Set([TO.statId]));
    expect(ranked[0]).toMatchObject({
      playerKey: "noTurnovers",
      categoryScores: { "12": 3, "19": null },
    });
  });

  it("tells unknown open-slot games from none", () => {
    const { ranked, unranked } = rankStreams(
      pool,
      [full, noTurnovers, satOut, player("noGame", { "12": 9, "19": 1 })],
      NO_PUNTS,
      {
        categoriesInPlay: new Set(["12", "19"]),
        openSlotGames: new Map([
          ["noTurnovers", 2],
          ["satOut", 2],
          ["noGame", 0],
        ]),
      }
    );
    expect(ranked).toEqual([]);
    expect(unranked.map(({ playerKey, reason }) => [playerKey, reason])).toEqual([
      ["full", "open-slot-games-unknown"],
      ["noGame", "no-open-slot-game"],
      ["noTurnovers", "missing-categories"],
      ["satOut", "no-games-played"],
    ]);
  });

  it("names categories rostered players give no scale for and scores nobody in them", () => {
    const flat = scoringPool(
      [PTS, CATEGORY.mpg, CATEGORY.blk, FG],
      [
        player("a", { "12": 10, "18": 1, "3": 0, "4": 0 }),
        player("b", { "12": 20, "18": 1, "3": 0, "4": 0 }),
      ]
    );
    const result = rankHolds(flat, [player("c", { "12": 15, "18": 3, "3": 5, "4": 5 })], NO_PUNTS);
    expect(result.unscoredCategories).toEqual(["26", "18", "5"]);
    expect(result.countedCategories).toEqual(["12"]);
    expect(result.ranked).toEqual([
      {
        playerKey: "c",
        rank: 1,
        score: 0,
        categoryScores: { "12": 0, "26": null, "18": null, "5": null },
      },
    ]);
  });

  it("ranks nobody when no category counts", () => {
    const { ranked, countedCategories } = rankHolds(pool, [full], new Set(["12", "19"]));
    expect(ranked).toEqual([]);
    expect(countedCategories).toEqual([]);
  });
});
