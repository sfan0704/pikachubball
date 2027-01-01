import { describe, expect, it } from "vitest";
import { dataFingerprint, rounded } from "../../../../server/mcp/report-section";
import { getDailyReportTool } from "../../../../server/mcp/tools/get-daily-report";
import { actionsSection } from "../../../../server/mcp/tools/report-actions";
import type { LeagueCategory } from "../../../../shared/domain";
import { CATEGORY, STANDARD_CATEGORIES, STAT } from "../../../support/builders";
import {
  contextOf,
  LEAGUE,
  MINE,
  playerKey,
  requestOf,
  SLOTS,
  THEIRS,
  type TestLeague,
  type TestPlayer,
} from "../../../support/report-actions";

const WED = "2026-11-11";
const THU = "2026-11-12";
const FRI = "2026-11-13";
const SUN = "2026-11-15";

/** My centre plays today and Friday; the guard slot has nobody all week. */
const LEAGUE_BASE: TestLeague = {
  mine: [
    { id: 1, slot: "C", nbaTeam: "BOS", line: { pts: 20, reb: 10 } },
    { id: 2, slot: "BN", nbaTeam: "NYK", line: { pts: 6, reb: 2, ast: 1 } },
  ],
  theirs: [
    { id: 3, slot: "C", nbaTeam: "BOS", line: { pts: 24, reb: 8, to: 4 } },
    { id: 4, slot: "G", nbaTeam: "MIA", line: { pts: 14, ast: 9, fgm: 4, tpm: 3, stl: 2, blk: 1 } },
  ],
  available: [],
  schedule: { BOS: [WED, FRI], NYK: [THU], MIA: [WED, THU, SUN], LAL: [WED, FRI, SUN] },
};

/** A ranked player as the tests read one. */
interface Row {
  readonly playerKey: string;
  readonly rank: number;
  readonly score: number;
  readonly averages: object;
  readonly categoryScores: object;
}

/** A row of this week's list. */
interface WeekRow extends Omit<Row, "score" | "categoryScores"> {
  readonly countedNights: string[];
  readonly unusedNights: string[];
  readonly plan: {
    readonly winsAdded: number;
    readonly ownWinsAdded: number;
    readonly plannedAdds: number;
    readonly startOn: string;
    readonly chancesAfterOwnNights: Record<string, number | null>;
    readonly chancesAfterLaterAdds: Record<string, number | null>;
  } | null;
}

interface Ranking {
  readonly countedCategories: string[];
  readonly unscoredCategories: string[];
  readonly playersRanked: number;
  readonly leftOut: object;
  readonly players: Row[];
}

interface Body {
  readonly categoryChances: Record<string, { chance: number | null }> | null;
  readonly addsLeft: { mine: object; theirs: object | null };
  readonly openLineupSlots: { status: string; days: { open: number }[] | null };
  readonly pool: object;
  readonly availableThisWeek: {
    readonly order: {
      readonly kind: string;
      readonly addsAllowed?: number;
      readonly winsByAdds?: { winsAdded: number; thisAddBrings: number }[];
    };
    readonly countedCategories?: string[];
    readonly leftOut: object;
    readonly players: WeekRow[];
  };
  readonly availableThisSeason: Ranking;
}

const section = (league: TestLeague, punts: string[] = []) =>
  actionsSection(requestOf(league, punts), contextOf(league));

const run = async (league: TestLeague, punts: string[] = []) =>
  (await section(league, punts)).body as Body;

/** The keys a ranking lists, in order. */
const keysOf = (ranking: { players: object[] }) =>
  ranking.players.map((player) => (player as { playerKey: string }).playerKey);

const SHOTS = { fgm: 8, fga: 16, ftm: 3, fta: 4 };

const COUNTED = [
  "fgm",
  "fga",
  "ftm",
  "fta",
  "tpm",
  "tpa",
  "pts",
  "reb",
  "ast",
  "stl",
  "blk",
  "to",
  "pf",
];

const guard = (id: number, more: Partial<TestPlayer> = {}): TestPlayer => ({
  id,
  nbaTeam: "MIA",
  positions: ["PG"],
  ...more,
});

describe("add and drop advice", () => {
  it("is nowhere in the section, which gives facts only", async () => {
    const body = await run({ ...LEAGUE_BASE, available: [guard(10)] });
    expect(Object.keys(body).sort()).toEqual([
      "addsCount",
      "addsLeft",
      "availableThisSeason",
      "availableThisWeek",
      "categoryChances",
      "openLineupSlots",
      "openRosterSpots",
      "pool",
      "rosterFacts",
      "score",
      "today",
    ]);
  });
});

describe("the matchup part of the actions section", () => {
  it("gives the score, adds left, and each category's finals and chance", async () => {
    const body = await run(LEAGUE_BASE);
    expect(body).toMatchObject({
      today: WED,
      score: {
        id: `${MINE}.score`,
        source: "Yahoo Fantasy",
        status: "verified",
        team: { teamKey: MINE, games: { left: 2 } },
        opponent: { teamKey: THEIRS, games: { left: 2 } },
        gamesLive: { mine: 0, theirs: 0 },
      },
      addsLeft: {
        mine: {
          thisWeek: { kind: "limited", used: 1, cap: 4, left: 3 },
          thisSeason: { kind: "unlimited" },
        },
        theirs: { thisWeek: { left: 0 } },
      },
    });
    const points = body.categoryChances?.[STAT.pts];
    expect(points).toMatchObject({
      id: `${STAT.pts}.chance`,
      source: "Pikachu rules",
      status: "estimate",
      settled: false,
    });
    // 40 against 76 with fewer games left.
    expect(points?.chance).toBeLessThan(0.1);
  });

  it("has no chances or plan without an opponent, and still ranks pickups on every category", async () => {
    const league = { ...LEAGUE_BASE, noOpponent: true };
    const body = await run({
      ...league,
      available: [guard(10), guard(11, { injury: "O" }), guard(12, { nbaTeam: "UTA" })],
    });
    expect(body).toMatchObject({
      score: { opponent: null, matchup: null },
      categoryChances: null,
      availableThisWeek: {
        order: { kind: "equal-weights", reason: "no-opponent" },
        leftOut: { out: 1 },
        playersUnranked: { "open-slot-games-unknown": 1 },
      },
    });
    expect(body.addsLeft.theirs).toBeNull();
    expect(body.availableThisWeek.countedCategories).toContain(STAT.pts);
    expect(body.availableThisWeek.players).toMatchObject([
      { playerKey: playerKey(10), countedNights: [WED, THU, SUN], unusedNights: [], plan: null },
    ]);
  });
});

describe("open lineup slots", () => {
  it("shows what is open each day from today", async () => {
    const { openLineupSlots } = await run(LEAGUE_BASE);
    expect(openLineupSlots.days).toEqual([
      { date: WED, startingSlots: 2, open: 1, positionsThatFit: ["PG", "SG"] },
      { date: THU, startingSlots: 2, open: 1, positionsThatFit: ["PG", "SG"] },
      { date: FRI, startingSlots: 2, open: 1, positionsThatFit: ["PG", "SG"] },
      { date: "2026-11-14", startingSlots: 2, open: 2, positionsThatFit: ["PG", "SG", "C"] },
      { date: SUN, startingSlots: 2, open: 2, positionsThatFit: ["PG", "SG", "C"] },
    ]);
  });

  it("doesn't count on players who are out or in an injured slot", async () => {
    const [centre, bench] = LEAGUE_BASE.mine;
    const league = {
      ...LEAGUE_BASE,
      mine: [
        { ...centre, injury: "O" },
        { ...bench, slot: "IL" },
      ],
    };
    const { openLineupSlots } = await run(league);
    expect(openLineupSlots.days?.map(({ open }) => open)).toEqual([2, 2, 2, 2, 2]);
  });

  it("keeps a started player's slot taken, and stops counting games that have begun", async () => {
    const league = {
      ...LEAGUE_BASE,
      live: ["BOS", "MIA"],
      available: [guard(10), { id: 11, nbaTeam: "LAL", positions: ["C"] }],
    };
    const body = await run(league);
    expect(body.openLineupSlots.days).toMatchObject([
      { date: WED, open: 1, positionsThatFit: ["PG", "SG"] },
      {},
      {},
      {},
      {},
    ]);
    const fits = Object.fromEntries(
      body.availableThisWeek.players.map((row) => [
        row.playerKey,
        [...row.countedNights, ...row.unusedNights].sort(),
      ])
    );
    expect(fits).toEqual({ [playerKey(10)]: [THU, SUN], [playerKey(11)]: [SUN] });
  });

  it("says it can't tell when the schedule lacks one of the user's players", async () => {
    const { BOS: _bos, ...schedule } = LEAGUE_BASE.schedule;
    const body = await run({ ...LEAGUE_BASE, schedule, available: [guard(10)] });
    expect(body.openLineupSlots).toMatchObject({ status: "not-checked", days: null });
    expect(body.availableThisWeek).toMatchObject({
      players: [],
      order: { kind: "none", reason: "no-forecast" },
    });
    expect(body.categoryChances?.[STAT.pts]).toMatchObject({
      status: "not-checked",
      chance: null,
      reason: "schedule-not-read",
    });
    expect(keysOf(body.availableThisSeason)).toEqual([playerKey(10)]);
  });

  it("can't tell with a starting slot the app doesn't know", async () => {
    const slots = [...SLOTS, { position: "X", count: 1, kind: "starting" as const, fits: null }];
    const { openLineupSlots } = await run({ ...LEAGUE_BASE, slots });
    expect(openLineupSlots).toMatchObject({ status: "not-checked", days: null });
  });
});

describe("pickup rankings", () => {
  /** A star centre with one game that fits, and a plain guard with three. */
  const available: TestPlayer[] = [
    { id: 10, nbaTeam: "LAL", positions: ["C"], line: { pts: 22, reb: 9 } },
    guard(11),
  ];

  it("orders this week by category wins added, and the season without looking at this week", async () => {
    const body = await run({ ...LEAGUE_BASE, available });
    expect(keysOf(body.availableThisSeason)).toEqual([playerKey(10), playerKey(11)]);
    const wins = body.availableThisWeek.players.map(({ plan }) => plan?.winsAdded ?? NaN);
    expect(wins).toHaveLength(2);
    expect(wins[0]).toBeGreaterThanOrEqual(wins[1]);
    const centre = body.availableThisWeek.players.find((row) => row.playerKey === playerKey(10));
    expect(centre).toMatchObject({ countedNights: [SUN], plan: { startOn: SUN } });
  });

  it("shows a punted category on every row and leaves it out of the score", async () => {
    const [plain, punting] = await Promise.all([
      run({ ...LEAGUE_BASE, available }),
      run({ ...LEAGUE_BASE, available }, [STAT.pts, STAT.reb]),
    ]);
    expect(punting.availableThisSeason.countedCategories).not.toContain(STAT.pts);
    for (const row of punting.availableThisSeason.players) {
      const statIds = STANDARD_CATEGORIES.map(({ statId }) => statId).sort();
      expect(Object.keys(row.averages).sort()).toEqual(statIds);
      expect(Object.keys(row.categoryScores).sort()).toEqual(statIds);
    }
    expect(plain.availableThisSeason.players[0].score).not.toBe(
      punting.availableThisSeason.players[0].score
    );
  });

  it("starts a waiver player's games on the day they clear", async () => {
    const ownership = { kind: "waivers", clearsOn: FRI } as const;
    const body = await run({ ...LEAGUE_BASE, available: [guard(10, { ownership })] });
    expect(body.pool).toMatchObject({ playersRead: 1, freeAgents: 0, onWaivers: 1 });
    expect(body.availableThisWeek.players[0]).toMatchObject({
      owner: ownership,
      countedNights: [SUN],
    });
  });

  it("keeps out players out of streams only, and players with too few games out of both", async () => {
    const body = await run({
      ...LEAGUE_BASE,
      available: [guard(10, { injury: "INJ" }), guard(11, { games: 3 }), guard(12, { games: 0 })],
    });
    expect(body.availableThisWeek).toMatchObject({
      players: [],
      order: { kind: "none", reason: "no-usable-night" },
    });
    expect(keysOf(body.availableThisSeason)).toEqual([playerKey(10)]);
    expect(body.availableThisSeason.leftOut).toEqual({ outForSeason: 0, tooFewGames: 2 });
  });

  it("keeps players out for the season out of both lists, each counted once", async () => {
    const body = await run({
      ...LEAGUE_BASE,
      available: [
        guard(10, { injury: "OFS", line: { pts: 30 } }),
        guard(11, { injury: "OFS", games: 2 }),
        guard(12, { injury: "O" }),
        guard(13),
      ],
    });
    expect(keysOf(body.availableThisWeek)).toEqual([playerKey(13)]);
    expect(body.availableThisWeek.leftOut).toEqual({ outForSeason: 2, tooFewGames: 0, out: 1 });
    expect(keysOf(body.availableThisSeason)).toEqual([12, 13].map(playerKey));
    expect(body.availableThisSeason.leftOut).toEqual({ outForSeason: 2, tooFewGames: 0 });
  });

  it("lists nobody when everyone available is out for the season", async () => {
    const body = await run({ ...LEAGUE_BASE, available: [guard(10, { injury: "OFS" })] });
    expect(body.availableThisWeek.order).toMatchObject({ reason: "no-usable-night" });
    for (const ranking of [body.availableThisWeek, body.availableThisSeason]) {
      expect(ranking).toMatchObject({
        players: [],
        playersRanked: 0,
        leftOut: { outForSeason: 1 },
      });
    }
  });

  it("gives the screen the same lists as the agents' report", async () => {
    const league = {
      ...LEAGUE_BASE,
      available: [...available, guard(12, { injury: "OFS" }), guard(13, { injury: "O" })],
    };
    const [agent, screen] = await Promise.all(
      [false, true].map(async (forScreen) => {
        const { body } = await actionsSection(
          { ...requestOf(league), forScreen },
          contextOf(league)
        );
        return body as Body;
      })
    );
    expect(screen.availableThisWeek.order.kind).toBe("streaming");
    expect(screen.availableThisWeek.players.length).toBeGreaterThan(0);
    expect(screen.availableThisWeek).toEqual(agent.availableThisWeek);
    expect(screen.categoryChances).toEqual(agent.categoryChances);
    expect(screen.availableThisSeason).toEqual(agent.availableThisSeason);
  });

  it("orders ties by player key, and the same data gives the same result in any order", async () => {
    const tied = [guard(12), guard(10), guard(11)];
    const [first, second] = await Promise.all([
      section({ ...LEAGUE_BASE, available: tied }),
      section({ ...LEAGUE_BASE, available: [...tied].reverse() }),
    ]);
    const { availableThisSeason } = first.body as Body;
    expect(keysOf(availableThisSeason)).toEqual([10, 11, 12].map(playerKey));
    expect(availableThisSeason.players.map(({ rank }) => rank)).toEqual([1, 1, 1]);
    expect(JSON.stringify(first.body)).toBe(JSON.stringify(second.body));
    expect(dataFingerprint(first.data)).toBe(dataFingerprint(second.data));
  });
});

describe("this week's streaming order", () => {
  /** A close week: both teams alike, and two guards to add. */
  const alike = { pts: 20, reb: 8, ast: 4, stl: 1, blk: 1, tpm: 2, to: 2, ...SHOTS };
  const close: TestLeague = {
    ...LEAGUE_BASE,
    mine: [{ id: 1, slot: "C", nbaTeam: "BOS", line: alike }],
    theirs: [
      { id: 3, slot: "C", nbaTeam: "BOS", line: alike },
      { id: 4, slot: "BN", nbaTeam: "NYK", line: { ...alike, pts: 12 } },
    ],
    available: [
      guard(10, { line: { ...alike, pts: 12 } }),
      guard(11, { nbaTeam: "LAL", line: { ...alike, pts: 14, blk: 0 } }),
    ],
  };
  const sumOf = (chances: Record<string, number | null>) =>
    Object.values(chances).reduce<number>((sum, chance) => sum + (chance ?? 0), 0);

  it("gives each player's nights, adds and chances, which add up to the wins shown", async () => {
    const { availableThisWeek, categoryChances } = await run(close);
    expect(availableThisWeek.order).toMatchObject({
      kind: "streaming",
      addsAllowed: 3,
      limitedBy: ["weekly"],
      hypothetical: false,
    });
    expect(availableThisWeek.players).toHaveLength(2);
    const now = sumOf(
      Object.fromEntries(
        Object.entries(categoryChances ?? {}).map(([statId, { chance }]) => [statId, chance])
      )
    );
    for (const { plan, countedNights } of availableThisWeek.players) {
      expect(plan?.startOn).toBe(countedNights[0]);
      expect(sumOf(plan?.chancesAfterOwnNights ?? {}) - now).toBeCloseTo(
        plan?.ownWinsAdded ?? 0,
        6
      );
      expect(sumOf(plan?.chancesAfterLaterAdds ?? {}) - now).toBeCloseTo(plan?.winsAdded ?? 0, 6);
    }
    const gains = availableThisWeek.order.winsByAdds ?? [];
    expect(gains).toHaveLength(3);
    expect(gains[2].winsAdded).toBeCloseTo(availableThisWeek.players[0].plan?.winsAdded ?? 0, 9);
    // Later adds are counted, never named.
    expect(JSON.stringify(availableThisWeek.players[0].plan)).not.toContain("466.p.");
  });

  it("shows what one add would do when none are left", async () => {
    const { availableThisWeek } = await run({ ...close, addsUsed: 4 });
    expect(availableThisWeek.order).toMatchObject({
      kind: "streaming",
      addsAllowed: 0,
      hypothetical: true,
      winsByAdds: [{ adds: 1 }],
    });
    expect(availableThisWeek.players[0].plan?.plannedAdds).toBe(1);
  });

  it("is held to the season's limit when that runs out first", async () => {
    const { availableThisWeek, addsLeft } = await run({
      ...close,
      seasonAddLimit: { kind: "limited", cap: 11 },
    });
    expect(addsLeft.mine).toMatchObject({ thisSeason: { left: 1 } });
    expect(availableThisWeek.order).toMatchObject({ addsAllowed: 1, limitedBy: ["season"] });
  });

  it.each([
    [
      "limit-unreadable",
      { weeklyAddLimit: { kind: "unreadable", reason: "missing" } },
      [] as string[],
    ],
    ["no-forecast", { live: ["BOS"] as string[], liveUnreadable: true }, []],
    ["all-punted", {}, STANDARD_CATEGORIES.map(({ statId }) => statId)],
    ["no-usable-night", { available: [] as TestPlayer[] }, []],
  ] as const)("lists nobody and says why: %s", async (reason, more, punts) => {
    const body = await run({ ...close, ...more }, [...punts]);
    expect(body.availableThisWeek).toMatchObject({ order: { kind: "none", reason }, players: [] });
    expect(body.availableThisSeason.players).toHaveLength(
      "available" in more ? 0 : punts.length > 0 ? 0 : 2
    );
  });
});

describe("the pool read", () => {
  const many = (count: number) => Array.from({ length: count }, (_, index) => guard(100 + index));

  it("reads every page and says how many players it read", async () => {
    const body = await run({ ...LEAGUE_BASE, available: many(260) });
    expect(body.pool).toEqual({
      id: `${LEAGUE}.pool`,
      source: "Yahoo Fantasy",
      status: "verified",
      playersRead: 260,
      freeAgents: 260,
      onWaivers: 0,
      complete: true,
      rosteredPlayersCompared: 4,
    });
    expect(body.availableThisSeason.playersRanked).toBe(260);
    expect(body.availableThisSeason.players).toHaveLength(20);
  });

  it("says so when a page fails, and doesn't call the ranking complete", async () => {
    const body = await run({ ...LEAGUE_BASE, available: many(260), poolFailsFrom: 200 });
    expect(body.pool).toMatchObject({
      playersRead: 200,
      complete: false,
      warning: expect.stringContaining("wasn't read to its end") as string,
    });
  });

  it("stays under 60,000 characters with 13 categories and full lists", async () => {
    const names = [
      "fgPct",
      "ftPct",
      "tpPct",
      "tpm",
      "pts",
      "reb",
      "ast",
      "stl",
      "blk",
      "to",
      "astTo",
      "pf",
      "mpg",
    ];
    const categories: LeagueCategory[] = names.map((name) => CATEGORY[name]);
    const mine = Array.from({ length: 15 }, (_, index) => ({
      ...LEAGUE_BASE.mine[1],
      id: 50 + index,
      line: { pts: 6 + index, ftm: 1 + (index % 3), fta: 4, pf: 1 + (index % 4) },
    }));
    const available = many(260).map((player) => ({
      ...player,
      // Uneven numbers in every category, so the figures are as long as real ones.
      line: Object.fromEntries(
        COUNTED.map((stat, index) => [stat, 1 + ((player.id * (index + 3)) % 97) / 17])
      ),
    }));
    const body = await run({ ...LEAGUE_BASE, mine, categories, available });
    expect(body.availableThisWeek.players).toHaveLength(20);
    expect(body.availableThisSeason.unscoredCategories).toEqual([STAT.mpg]);
    expect(JSON.stringify(rounded(body)).length).toBeLessThan(60_000);
  });
});

describe("get_daily_report with section actions", () => {
  it("returns the section with the report's shared fields", async () => {
    const schedule = { ...LEAGUE_BASE.schedule, CHI: ["2026-11-10"] };
    const result = await getDailyReportTool.run(
      { leagueKey: LEAGUE, punts: ["PTS"], section: "actions" },
      contextOf({ ...LEAGUE_BASE, schedule, final: ["2026-11-10"], available: [guard(10)] })
    );
    expect(result).toMatchObject({
      status: "ready",
      section: "actions",
      reportDate: "2026-11-10",
      punts: [{ statId: STAT.pts }],
      pool: { playersRead: 1, complete: true },
      availableThisSeason: { players: [{ playerKey: playerKey(10), rank: 1 }] },
    });
  });
});
