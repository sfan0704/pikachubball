import { describe, expect, it } from "vitest";
import {
  bestPickups,
  compareSwaps,
  gamesThatFit,
  swapCheck,
  type LineupWeek,
  type RosterSlot,
  type Swap,
  type SwapPlayer,
  type SwapSetting,
} from "../../../shared/domain";
import { buildStatLine, CATEGORY, STAT, type TestLine } from "../../support/builders";

const [MON, TUE, WED] = ["2026-11-09", "2026-11-10", "2026-11-11"];

const guardSlot: RosterSlot = { position: "G", count: 1, kind: "starting", fits: ["PG", "SG"] };
const SLOTS: RosterSlot[] = [
  guardSlot,
  { position: "BN", count: 2, kind: "bench", fits: ["PG", "SG", "C"] },
];
const WEEK: LineupWeek = { dates: [MON, TUE, WED], rosterSlots: SLOTS, locks: [] };

/** A guard whose one game adds `oneGame`, with the given one-game line. */
const guard = (
  playerKey: string,
  oneGame: number | null,
  dates: string[],
  line: TestLine = { pts: 10 }
): SwapPlayer => ({
  playerKey,
  positions: ["PG"],
  season: { gamesPlayed: 1, line: buildStatLine(line) },
  oneGame,
  dates,
});

const setting = (roster: SwapPlayer[], more: Partial<SwapSetting> = {}): SwapSetting => ({
  week: WEEK,
  roster,
  pace: { counted: { [STAT.ftm]: 8, [STAT.fta]: 10 }, perGame: {}, gamesLeft: 0 },
  categories: [CATEGORY.pts],
  ...more,
});

describe("gamesThatFit", () => {
  it("starts the best player each day and benches the rest", () => {
    const fitting = gamesThatFit(WEEK, [guard("weak", 1, [MON, TUE]), guard("good", 2, [TUE])]);
    expect(Object.fromEntries(fitting ?? [])).toEqual({ weak: [MON], good: [TUE] });
  });

  it("puts a player with an unknown score behind a known one", () => {
    const fitting = gamesThatFit(WEEK, [guard("a", null, [MON]), guard("b", -5, [MON])]);
    expect(fitting?.get("b")).toEqual([MON]);
    expect(fitting?.get("a")).toEqual([]);
  });

  it("leaves out a slot whose player's game has begun, on that date only", () => {
    const locked = { ...WEEK, locks: [{ date: MON, slot: "G" }] };
    expect(gamesThatFit(locked, [guard("a", 1, [MON, TUE])])?.get("a")).toEqual([TUE]);
  });

  it("can't tell with a starting slot the app doesn't know", () => {
    const rosterSlots = [{ ...guardSlot, fits: null }];
    expect(gamesThatFit({ ...WEEK, rosterSlots }, [])).toBeNull();
    expect(compareSwaps(setting([], { week: { ...WEEK, rosterSlots } }), [], [])).toBeNull();
  });
});

describe("compareSwaps", () => {
  it("counts only games that get into the lineup, with the bench player who takes over", () => {
    const roster = [
      guard("star", 3, [MON]),
      guard("weak", 1, [MON, TUE], { pts: 4 }),
      guard("bench", 0.5, [TUE], { pts: 3 }),
    ];
    // Dropping weak gives Tuesday to bench; the add sits behind star on Monday and plays Wednesday.
    const [swap] = compareSwaps(setting(roster), [guard("add", 2, [MON, WED])], ["weak"]) ?? [];
    expect(swap).toEqual({
      add: "add",
      drop: "weak",
      score: 1.5,
      addedGames: 1,
      lostGames: 1,
      change: { [STAT.pts]: 10 - 4 + 3 },
    });
  });

  it("starts a waiver player's games on the day they clear", () => {
    const roster = [guard("weak", 1, [MON, TUE, WED])];
    const late = guard("late", 2, [WED]);
    const now = guard("now", 2, [MON, TUE, WED]);
    const swaps = compareSwaps(setting(roster), [late, now], ["weak"]) ?? [];
    expect(swaps.map(({ add, score, addedGames }) => [add, score, addedGames])).toEqual([
      ["now", 3, 3],
      ["late", -1, 1],
    ]);
  });

  it("adds a player to an open roster spot without a drop", () => {
    const [swap] = compareSwaps(setting([]), [guard("add", 2, [MON])], [null]) ?? [];
    expect(swap).toMatchObject({ drop: null, score: 2, lostGames: 0 });
  });

  it("moves a percentage by makes and attempts, never by averaging", () => {
    const add = guard("add", 1, [MON], { ftm: 2, fta: 10 });
    const [swap] = compareSwaps(setting([], { categories: [CATEGORY.ftPct] }), [add], [null]) ?? [];
    // 8 of 10 becomes 10 of 20.
    expect(swap.change[STAT.ftPct]).toBeCloseTo(-0.3);
  });

  it("lists ties by the players' keys", () => {
    const roster = [guard("y", 1, [TUE]), guard("x", 1, [TUE])];
    const adds = [guard("b", 2, [MON]), guard("a", 2, [MON])];
    const swaps = compareSwaps(setting(roster), adds, ["y", "x"]) ?? [];
    expect(swaps.map(({ add, drop }) => `${add}-${drop}`)).toEqual(["a-x", "a-y", "b-x", "b-y"]);
  });

  it("gives null, never 0, for a number it doesn't have", () => {
    const unknown = { ...guard("add", null, [MON]), season: null };
    const [swap] = compareSwaps(setting([]), [unknown], [null]) ?? [];
    expect(swap).toMatchObject({ score: null, addedGames: 1, change: { [STAT.pts]: null } });
    const noPace = setting([], {
      categories: [CATEGORY.ftPct],
      pace: { counted: {}, perGame: {}, gamesLeft: 0 },
    });
    const [ratio] = compareSwaps(noPace, [guard("add", 1, [MON])], [null]) ?? [];
    expect(ratio.change[STAT.ftPct]).toBeNull();
  });
});

const swap = (add: string, score: number | null, drop = "x"): Swap => ({
  add,
  drop,
  score,
  addedGames: 1,
  lostGames: 1,
  change: {},
});

describe("bestPickups", () => {
  it("keeps every swap of the 5 pickups with the best swap, and none without a score", () => {
    const swaps = ["a", "b", "c", "d", "e", "f"].map((add, index) => swap(add, 9 - index));
    const all = [...swaps, swap("a", 0, "y"), swap("f", 0, "y"), swap("b", null, "y")];
    expect(bestPickups(all).map(({ add, drop }) => add + drop)).toEqual([
      "ax",
      "bx",
      "cx",
      "dx",
      "ex",
      "ay",
    ]);
  });
});

describe("swapCheck", () => {
  const evidence = { swaps: [swap("a", 1)], addsLeft: 2, poolComplete: true, settled: null };

  it("says yes when the best swap reaches the cut-off", () => {
    expect(swapCheck(evidence)).toEqual({
      result: "yes",
      reason: null,
      numbers: {
        bestGain: 1,
        minGain: 1,
        addsLeft: 2,
        swapsCompared: 1,
        swapsUnknown: 0,
        poolComplete: true,
      },
    });
  });

  it("says to keep the add when the best swap falls short", () => {
    const answer = swapCheck({ ...evidence, swaps: [swap("a", 0.999)] });
    expect(answer).toMatchObject({ result: "no", reason: "gain-too-small" });
  });

  it("says no with no adds left, whatever the gain", () => {
    expect(swapCheck({ ...evidence, addsLeft: 0 })).toMatchObject({
      result: "no",
      reason: "no-adds-left",
    });
    expect(swapCheck({ ...evidence, addsLeft: null })).toMatchObject({
      result: "yes",
      numbers: { addsLeft: null },
    });
  });

  it("can say yes on an incomplete pool, but never no", () => {
    expect(swapCheck({ ...evidence, poolComplete: false }).result).toBe("yes");
    expect(swapCheck({ ...evidence, poolComplete: false, swaps: [swap("a", 0)] })).toMatchObject({
      result: "not-checked",
      reason: "pool-incomplete",
    });
  });

  it("isn't checked when a swap that could win has a missing number", () => {
    const swaps = [swap("a", 0), swap("b", null)];
    expect(swapCheck({ ...evidence, swaps })).toMatchObject({
      result: "not-checked",
      reason: "missing-numbers",
      numbers: { swapsCompared: 1, swapsUnknown: 1 },
    });
  });

  it("gives the reason that settles it before any swap is weighed", () => {
    const settled = { result: "not-checked", reason: "no-opponent" } as const;
    expect(swapCheck({ ...evidence, swaps: [], settled })).toMatchObject({
      ...settled,
      numbers: { bestGain: null, swapsCompared: 0 },
    });
  });
});
