import { describe, expect, it } from "vitest";
import { cleanToolValue } from "../../../../server/mcp/others-text-step";
import { TRADE_WRITING_RULES } from "../../../../server/mcp/trade-writing-rules";
import { evaluateTradeTool } from "../../../../server/mcp/tools/evaluate-trade";
import { REPORT_RULES_VERSION, TRADE_RULES } from "../../../../shared/domain";
import { CATEGORY, STANDARD_CATEGORIES, STAT } from "../../../support/builders";
import {
  contextOf,
  LEAGUE,
  MINE,
  playerKey,
  THEIRS,
  type TestLeague,
  type TestPlayer,
} from "../../../support/report-actions";

const YESTERDAY = "2026-11-10";
const P = playerKey;

/** Three streamers who average 9 points between them, behind a better one who is hurt. */
const AVAILABLE: TestPlayer[] = [
  { id: 9, line: { pts: 40 }, injury: "GTD" },
  { id: 10, line: { pts: 12 } },
  { id: 11, line: { pts: 9 } },
  { id: 12, line: { pts: 6 } },
  { id: 13, line: { pts: 1 } },
];

/** Four roster spots and an IL slot a team; the report's day is Nov 10, 22 days into the season. */
const LEAGUE_BASE: TestLeague = {
  mine: [
    { id: 1, slot: "C", line: { pts: 20 } },
    { id: 2, slot: "BN", line: { pts: 6 } },
  ],
  theirs: [
    { id: 3, slot: "C", line: { pts: 24 }, injury: "Q" },
    { id: 4, slot: "G", line: { pts: 14 } },
    { id: 5, slot: "BN", line: { pts: 16 } },
    { id: 6, slot: "BN", line: { pts: 2 } },
    { id: 7, slot: "IL", line: { pts: 1 }, injury: "O" },
  ],
  available: AVAILABLE,
  schedule: { BOS: [YESTERDAY] },
  final: [YESTERDAY],
  tradeDeadline: "2026-11-11",
};

interface Outcome {
  readonly streamersPerSpot: number | null;
  readonly rivalsBeaten: { before: number; after: number; change: number };
  readonly categories: Record<string, { weeklyChange: Record<string, number>; counted: boolean }>;
}

interface Comparison {
  readonly streamers: { playerKey: string; name: string }[];
  readonly mine: { status: string; streamerScore: number; outcomes: Outcome[] };
  readonly theirs: { status: string; streamerScore: number; outcomes: Outcome[] };
}

interface TradedRow {
  readonly playerKey: string;
  readonly keeperPrice: number | string | null;
}

interface Body {
  readonly dataFingerprint: string;
  readonly theirPunts: unknown;
  readonly players: TradedRow[];
  readonly season: Comparison;
  readonly last14: Comparison;
  readonly rosterSpots: Record<"mine" | "theirs", object>;
}

/** Two of the user's players for one of theirs. */
const TWO_FOR_ONE = { otherTeamKey: THEIRS, give: [P(1), P(2)], get: [P(3)] };
const ONE_FOR_ONE = { otherTeamKey: THEIRS, give: [P(1)], get: [P(3)] };

const ask = async (asked: object = TWO_FOR_ONE, league: Partial<TestLeague> = {}) =>
  (await evaluateTradeTool.run(
    { leagueKey: LEAGUE, punts: "none", ...asked },
    contextOf({ ...LEAGUE_BASE, ...league })
  )) as Body;

describe("an uneven trade", () => {
  it("fills the free spot with 1.2 and with 2.1 streamers, named, on makes and attempts", async () => {
    const body = await ask();

    expect(body).toMatchObject({
      status: "ready",
      rulesVersion: REPORT_RULES_VERSION,
      writingRules: TRADE_WRITING_RULES,
      teams: { mine: { teamKey: MINE, teamName: "Team 1" }, theirs: { teamKey: THEIRS } },
      rivals: 1,
      method: { gamesPerWeekHeld: 3, streamersPerFreeSpot: [1.2, 2.1] },
    });
    for (const { streamers, mine, theirs } of [body.season, body.last14]) {
      // The best one has an injury tag, so the next three stand in.
      expect(streamers).toMatchObject([
        { playerKey: P(10), name: "Player 10" },
        { playerKey: P(11) },
        { playerKey: P(12) },
      ]);
      expect(mine.outcomes.map(({ streamersPerSpot }) => streamersPerSpot)).toEqual([1.2, 2.1]);
      // 3 games × (24 − 20 − 6 + 1.2 × 9), and the opposite for the other team.
      expect(mine.outcomes[0].categories[STAT.pts].weeklyChange).toEqual({ [STAT.pts]: 26.4 });
      expect(theirs.outcomes[0].categories[STAT.pts].weeklyChange).toEqual({ [STAT.pts]: -26.4 });
      expect(mine.outcomes[1].categories[STAT.pts].weeklyChange).toEqual({ [STAT.pts]: 50.7 });
      // 550 points so far, and the change over 22 days.
      expect(mine.outcomes[0].categories[STAT.pts]).toMatchObject({
        seasonValue: { before: 550, after: 632.971 },
        rivalsBeaten: { before: 0.5, after: 1, change: 0.5 },
      });
      // One player fewer and 1.2 streamers more: 3 games × 0.2 of an ordinary line.
      expect(mine.outcomes[0].categories["5"]).toMatchObject({
        weeklyChange: { [STAT.fgm]: 3.6, [STAT.fga]: 7.8 },
      });
    }
  });

  it("gives each traded player's numbers, tag, scores and price, and flags one below a streamer", async () => {
    const keeperPrices = [
      { playerKey: P(1), price: 42 },
      { playerKey: P(3), price: "round 5" },
    ];
    const { players } = await ask({ ...TWO_FOR_ONE, keeperPrices });

    expect(players).toMatchObject([
      { playerKey: P(1), name: "Player 1", from: MINE, to: THEIRS, keeperPrice: 42 },
      { playerKey: P(2), keeperPrice: null },
      { playerKey: P(3), from: THEIRS, to: MINE, keeperPrice: "round 5" },
    ]);
    expect(players[1]).toMatchObject({
      injury: { tag: null },
      stats: {
        season: { gamesPlayed: 10, averages: { [STAT.pts]: { value: 6 } } },
        last14: { gamesPlayed: 5, averages: { [STAT.pts]: { value: 6 } } },
      },
      scores: { season: { mine: { score: expect.any(Number), belowStreamer: "yes" } } },
    });
    expect(players[2]).toMatchObject({
      injury: { tag: { designation: "Q" } },
      scores: { season: { mine: { belowStreamer: "no" }, theirs: { belowStreamer: "no" } } },
    });
  });

  it("says so when the available players weren't read to the end", async () => {
    const more = Array.from({ length: 30 }, (_, index) => ({ id: 20 + index, line: { pts: 0 } }));
    const body = await ask(TWO_FOR_ONE, {
      available: [...AVAILABLE, ...more],
      poolFailsFrom: 25,
      rosteredNotRead: [6],
    });
    expect(body).toMatchObject({
      pool: { complete: false, warning: expect.any(String), rosteredWarning: expect.any(String) },
    });
  });

  it("is unknown, never a plain sum, without a healthy streamer", async () => {
    const { season } = await ask(TWO_FOR_ONE, { available: [AVAILABLE[0]] });
    expect(season).toMatchObject({ streamers: [], mine: { status: "not-checked" } });
    expect(season.mine.outcomes[0].categories[STAT.pts]).toMatchObject({
      weeklyChange: { [STAT.pts]: null },
      rivalsBeaten: { after: null, change: null },
      unknown: { reason: "no-streamer" },
    });
  });
});

describe("an even trade", () => {
  it("has one result with no streamers in it", async () => {
    const { season } = await ask(ONE_FOR_ONE);
    expect(season.mine.outcomes).toHaveLength(1);
    expect(season.mine).toMatchObject({ status: "estimate" });
    expect(season.mine.outcomes[0]).toMatchObject({
      streamersPerSpot: null,
      categories: { [STAT.pts]: { weeklyChange: { [STAT.pts]: 12 } } },
    });
  });

  it("says which player's stats weren't read", async () => {
    const body = await ask(ONE_FOR_ONE, { rosteredNotRead: [3] });
    expect(body.season.mine.outcomes[0].categories[STAT.pts]).toMatchObject({
      unknown: { reason: "player-stats-unknown", playerKeys: [P(3)] },
    });
    expect(body.players[1]).toMatchObject({
      stats: { season: { gamesPlayed: null, averages: { [STAT.pts]: { value: null } } } },
      scores: { season: { mine: { score: null, belowStreamer: "not-checked" } } },
    });
  });
});

describe("what never changes the numbers", () => {
  const numbers = ({ season, last14, dataFingerprint }: Body) => ({
    season,
    last14,
    dataFingerprint,
  });

  it("keeper prices, and the order players are listed in", async () => {
    const plain = await ask();
    const priced = await ask({
      ...TWO_FOR_ONE,
      give: [P(2), P(1)],
      keeperPrices: [{ playerKey: P(1), price: 42 }],
    });
    expect(numbers(priced)).toEqual(numbers(plain));
    expect(priced.players.map((row) => row.playerKey)).toEqual([P(1), P(2), P(3)]);
    expect(await ask()).toEqual(plain);
  });

  it("the user's saved punts for the user's side only, unless the agent sends others", async () => {
    const saved = await ask({ ...TWO_FOR_ONE, punts: undefined }, { savedPunts: [STAT.pts] });
    const sent = await ask({ ...TWO_FOR_ONE, punts: ["PTS"] });
    expect(saved).toMatchObject({ puntsSource: "saved", theirPunts: "not-given" });
    expect([saved.season, saved.last14]).toEqual([sent.season, sent.last14]);

    const unknown = await ask({ ...TWO_FOR_ONE, punts: undefined });
    expect(unknown).toMatchObject({ status: "punts-not-chosen" });
    expect(unknown).not.toHaveProperty("season");
  });

  it("the user's punts, for the other team", async () => {
    const body = await ask({ ...TWO_FOR_ONE, punts: ["PTS"] });
    expect(body.theirPunts).toBe("not-given");
    expect(body.season.mine.outcomes[0].categories[STAT.pts].counted).toBe(false);
    expect(body.season.theirs).toEqual((await ask()).season.theirs);

    const told = await ask({ ...TWO_FOR_ONE, theirPunts: ["TO"] });
    expect(told.theirPunts).toEqual([{ statId: STAT.to, name: "TO" }]);
    expect(told.season.theirs.outcomes[0].categories[STAT.to].counted).toBe(false);
    expect(told.season.mine).toEqual((await ask()).season.mine);
  });
});

describe("the data fingerprint", () => {
  it("changes when a streamer moves to waivers, which the result shows", async () => {
    const onWaivers = AVAILABLE.map((player) =>
      player.id === 10
        ? { ...player, ownership: { kind: "waivers" as const, clearsOn: "2026-11-13" } }
        : player
    );
    const [before, after] = [await ask(), await ask(TWO_FOR_ONE, { available: onWaivers })];
    expect(after.season.streamers[0]).toMatchObject({ owner: { kind: "waivers" } });
    expect(after.season.mine).toEqual(before.season.mine);
    expect(after.dataFingerprint).not.toBe(before.dataFingerprint);
  });
});

describe("roster spots", () => {
  it("counts how many a team is over its limit and names nobody to drop, players in an IL slot aside", async () => {
    const { rosterSpots } = await ask();
    expect(rosterSpots).toMatchObject({
      mine: { limit: 4, playersAfter: 1, overBy: 0 },
      theirs: { limit: 4, playersAfter: 5, overBy: 1 },
    });
    expect(rosterSpots.theirs).not.toHaveProperty("likelyDrops");
  });

  it("counts a player who comes from an IL slot, and isn't checked with a slot the app doesn't know", async () => {
    const fromIl = await ask({ otherTeamKey: THEIRS, give: [P(1)], get: [P(7)] });
    expect(fromIl.rosterSpots.theirs).toMatchObject({ playersAfter: 5, overBy: 1 });

    const slots = [{ position: "X", count: 1, kind: null, fits: null }];
    const unknown = await ask(TWO_FOR_ONE, { slots });
    expect(unknown.rosterSpots.theirs).toMatchObject({
      status: "not-checked",
      limit: null,
      overBy: null,
    });
  });
});

describe("the trade deadline", () => {
  it.each([
    ["2026-11-11", { lastDay: { value: "2026-11-11" }, passed: false }],
    ["2026-11-10", { lastDay: { value: "2026-11-10" }, passed: true }],
    [null, { lastDay: { value: null, reason: "unavailable" }, passed: null }],
  ])("%s", async (tradeDeadline, expected) => {
    expect(await ask(TWO_FOR_ONE, { tradeDeadline })).toMatchObject({ tradeDeadline: expected });
  });
});

describe("a trade that can't be evaluated is refused", () => {
  it.each([
    ["the user's own team", { otherTeamKey: MINE }, /user's own team/],
    ["a team of no league", { otherTeamKey: `${LEAGUE}.t.99` }, /isn't a team of this league/],
    ["giving their player", { give: [P(4)] }, /466\.p\.4 in give isn't on 466\.l\.1\.t\.1/],
    ["getting a free agent", { get: [P(10)] }, /466\.p\.10 in get isn't on 466\.l\.1\.t\.2/],
    ["a player twice", { give: [P(1), P(1)] }, /466\.p\.1 is in the trade more than once/],
    ["an unknown punt of theirs", { theirPunts: ["dunks"] }, /no category dunks/],
    [
      "a price for someone else",
      { keeperPrices: [{ playerKey: P(4), price: 5 }] },
      /players in the trade only, not 466\.p\.4/,
    ],
  ])("%s", async (_name, wrong, message) => {
    await expect(ask({ ...TWO_FOR_ONE, ...wrong })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringMatching(message),
    });
  });

  it("when Yahoo doesn't date the season's start", async () => {
    await expect(ask(TWO_FOR_ONE, { seasonStart: null })).rejects.toMatchObject({
      code: "YAHOO_UNAVAILABLE",
    });
  });

  it.each([
    ["preseason", "season-not-started"],
    ["finished", "season-finished"],
  ] as const)("in a %s league, saying so without writing rules", async (status, expected) => {
    const body = await ask(TWO_FOR_ONE, { status });
    expect(body).toMatchObject({ status: expected, message: expect.stringMatching(/trade/) });
    expect(body).not.toHaveProperty("writingRules");
  });
});

describe("the size and words of the result", () => {
  /** Six for five in a league with 13 categories, one of them not supported, and full rosters. */
  const wide = async () => {
    const more = ["tpPct", "astTo", "pf", "mpg"].map((name) => CATEGORY[name]);
    const team = (first: number, count: number): TestPlayer[] =>
      Array.from({ length: count }, (_, index) => ({ id: first + index, line: { pts: index } }));
    return ask(
      {
        otherTeamKey: THEIRS,
        give: [100, 101, 102, 103, 104, 105].map(P),
        get: [200, 201, 202, 203, 204].map(P),
        theirPunts: "none",
      },
      {
        categories: [...STANDARD_CATEGORIES, ...more],
        mine: team(100, 16),
        theirs: team(200, 16),
      }
    );
  };

  it("stays under 60,000 characters, with every category for both teams", async () => {
    const body = await wide();
    expect(Object.keys(body.season.mine.outcomes[0].categories)).toHaveLength(13);
    expect(body.season.mine.outcomes[0].categories["26"]).toMatchObject({
      counted: false,
      unknown: { reason: "category-not-supported" },
    });
    expect(JSON.stringify(body).length).toBeLessThan(60_000);
  });

  it("gives no verdict; the writing rules leave the call to the agent", async () => {
    const { writingRules, ...facts } = (await ask()) as Body & { writingRules: unknown };
    expect(JSON.stringify(facts)).not.toMatch(/\b(good|bad|fair|unfair|accept|reject|win-win)\b/i);
    expect(cleanToolValue(writingRules)).toEqual(TRADE_WRITING_RULES);
    // The rules name the fixed streamer counts in words, so they must change together.
    for (const count of TRADE_RULES.streamersPerSpot) {
      expect(TRADE_WRITING_RULES.rules.join(" ")).toContain(String(count));
    }
  });
});
