import { describe, expect, it } from "vitest";
import {
  lineOf,
  planStreaming,
  type StreamCandidate,
  type StreamingInput,
  type StreamingOrder,
  type WeekForecast,
} from "../../../shared/domain";
import { gainsByAdds } from "../../../shared/domain/streaming-order";
import { STANDARD_CATEGORIES, STAT } from "../../support/builders";
import {
  addsLeftThisWeek,
  buildStreaming,
  candidate,
  PUNTS,
  shareOf,
} from "../../support/streaming";
import {
  buildSnapshot,
  DAYS,
  seasonOf,
  snapshotPlayer,
  totalsOf,
} from "../../support/week-forecast";

const [TONIGHT, , THIRD, FOURTH] = DAYS;

/** Five made-up free agents; the second day has no open slot. */
const FIVE: readonly StreamCandidate[] = [
  candidate({
    playerKey: "466.p.1",
    season: shareOf("guard", 0.5),
    dates: [TONIGHT, DAYS[1], FOURTH],
  }),
  candidate({ playerKey: "466.p.2", season: shareOf("big", 0.5), dates: [DAYS[1], THIRD] }),
  candidate({ playerKey: "466.p.3", season: shareOf("wing", 0.5), dates: [TONIGHT, THIRD] }),
  candidate({ playerKey: "466.p.4", season: shareOf("wing", 0.6), dates: [FOURTH] }),
  candidate({ playerKey: "466.p.5", season: shareOf("guard", 0.4), dates: [THIRD, FOURTH] }),
];

function ordered(overrides: Partial<StreamingInput>): Extract<StreamingOrder, { kind: "ordered" }> {
  const order = planStreaming(buildStreaming(overrides));
  if (order.kind !== "ordered") {
    throw new Error(`No order: ${order.reason}`);
  }
  return order;
}

function change(after: WeekForecast["categories"], before: WeekForecast["categories"]): number {
  return STANDARD_CATEGORIES.filter(({ statId }) => !PUNTS.has(statId)).reduce(
    (sum, { statId }) => {
      const [a, b] = [after[statId], before[statId]];
      return a.kind === "forecast" && b.kind === "forecast" ? sum + a.chance - b.chance : NaN;
    },
    0
  );
}

const everythingBut = (...statIds: string[]) =>
  new Set(STANDARD_CATEGORIES.map(({ statId }) => statId).filter((id) => !statIds.includes(id)));

describe("planStreaming", () => {
  // From the historical replay's own code (FAN-247's replay.py) on the same made-up week.
  it.each([
    [1, { 1: 0.461845, 2: 0.194045, 3: 0.522005, 4: 0.327398, 5: 0.386542 }, [1, 1, 1, 1, 1]],
    [2, { 1: 0.562671, 2: 0.451525, 3: 0.77746, 4: 0.327398, 5: 0.501605 }, [2, 2, 2, 1, 2]],
    [3, { 1: 0.7446, 2: 0.451525, 3: 0.77746, 4: 0.327398, 5: 0.501605 }, [3, 2, 2, 1, 2]],
  ])("matches the historical replay with %i adds", (adds, gains, plannedAdds) => {
    const { players } = ordered({ candidates: FIVE, balances: addsLeftThisWeek(adds) });
    for (const [id, gain] of Object.entries(gains)) {
      const plan = players.find(({ playerKey }) => playerKey === `466.p.${id}`);
      expect(plan?.gain).toBeCloseTo(gain, 5);
      expect(plan?.plannedAdds).toBe(plannedAdds[Number(id) - 1]);
    }
    expect(players[0].playerKey).toBe("466.p.3");
  });

  it("gives each player's nights, adds and gains, which add up to the chances", () => {
    const { now, players } = ordered({ candidates: FIVE });
    const guard = players.find(({ playerKey }) => playerKey === "466.p.1");
    expect(guard).toMatchObject({
      plannedAdds: 3,
      startOn: TONIGHT,
      countedNights: [TONIGHT],
      unusedNights: [FOURTH],
    });
    for (const { gain, ownGain, afterOwn, afterAll } of players) {
      expect(change(afterOwn, now)).toBeCloseTo(ownGain, 8);
      expect(change(afterAll, now)).toBeCloseTo(gain, 8);
    }
  });

  it("never names a later add", () => {
    const { players, gainByAdds } = ordered({ candidates: FIVE });
    for (const { playerKey, ...rest } of players) {
      expect(playerKey).toMatch(/^466\.p\.\d$/);
      expect(JSON.stringify(rest)).not.toContain("466.p.");
    }
    expect(JSON.stringify(gainByAdds)).not.toContain("466.p.");
  });

  it("says what each add is worth and which limit decides", () => {
    const { allowance, gainByAdds } = ordered({ candidates: FIVE });
    expect(allowance).toMatchObject({ adds: 3, nights: 3, limitedBy: ["weekly", "nights"] });
    expect(gainByAdds.map(({ adds, plannedAdds }) => [adds, plannedAdds])).toEqual([
      [1, 1],
      [2, 2],
      [3, 2],
    ]);
    expect(gainByAdds[1].marginalGain).toBeCloseTo(0.77746 - 0.522005, 5);
    expect(gainByAdds[2].marginalGain).toBe(0);
  });

  it("looks for threes once the first add has settled assists", () => {
    const close = (left: readonly string[]) =>
      ordered({
        snapshot: buildSnapshot({
          punts: everythingBut(STAT.ast, STAT.tpm),
          mine: { counted: totalsOf({ ast: 50, tpm: 24 }), players: [] },
          theirs: {
            counted: totalsOf({ ast: 52, tpm: 25 }),
            players: [snapshotPlayer({ playerKey: "rival", dates: [TONIGHT] })],
          },
        }),
        candidates: [
          candidate({ playerKey: "466.p.1", season: seasonOf({ ast: 20 }, 20), dates: [TONIGHT] }),
          candidate({ playerKey: "466.p.2", season: seasonOf({ ast: 9 }, 20), dates: [THIRD] }),
          candidate({ playerKey: "466.p.3", season: seasonOf({ tpm: 3 }, 20), dates: [THIRD] }),
        ].filter(({ playerKey }) => left.includes(playerKey)),
        balances: addsLeftThisWeek(2),
      });
    const all = close(["466.p.1", "466.p.2", "466.p.3"]);
    // Before anyone is added the passer is the better add, so weights that stood still would pick them again.
    const alone = all.players.map(({ playerKey, ownGain }) => ({ playerKey, ownGain }));
    const own = (key: string) => alone.find(({ playerKey }) => playerKey === key)?.ownGain ?? NaN;
    expect(own("466.p.2")).toBeGreaterThan(own("466.p.3"));
    const first = ({ players }: typeof all) =>
      players.find(({ playerKey }) => playerKey === "466.p.1")?.gain ?? NaN;
    expect(first(all)).toBe(first(close(["466.p.1", "466.p.3"])));
    expect(first(all)).toBeGreaterThan(first(close(["466.p.1", "466.p.2"])) + 0.1);
  });

  it("breaks equal gains by the lowest player id, by number", () => {
    const twin = { dates: [THIRD] };
    const { players } = ordered({
      candidates: [
        candidate({ playerKey: "466.p.10", ...twin }),
        candidate({ playerKey: "466.p.9", ...twin }),
      ],
    });
    expect(players.map(({ playerKey }) => playerKey)).toEqual(["466.p.9", "466.p.10"]);
    expect(players.map(({ plannedAdds }) => plannedAdds)).toEqual([1, 1]);
  });

  it("gives the same order however the players arrive", () => {
    expect(ordered({ candidates: [...FIVE].reverse() })).toEqual(ordered({ candidates: FIVE }));
  });

  it("lets a harmful player show a loss, and the spot stay empty", () => {
    const { players, gainByAdds } = ordered({
      snapshot: buildSnapshot({ punts: everythingBut(STAT.to) }),
      candidates: [candidate({ dates: [THIRD, FOURTH] })],
    });
    expect(players[0].gain).toBeLessThan(0);
    expect(players[0].countedNights).toHaveLength(1);
    expect(gainByAdds[0]).toEqual({ adds: 1, gain: 0, marginalGain: 0, plannedAdds: 0 });
  });

  it("shows what one add would do when none are left, and says so", () => {
    const none = ordered({ candidates: FIVE, balances: addsLeftThisWeek(0) });
    expect(none).toMatchObject({
      hypothetical: true,
      allowance: { adds: 0, limitedBy: ["weekly"] },
    });
    const one = ordered({ candidates: FIVE, balances: addsLeftThisWeek(1) });
    expect(one.hypothetical).toBe(false);
    expect(none.players).toEqual(one.players);
    expect(none.gainByAdds).toHaveLength(1);
  });

  it("names why a player is left out", () => {
    const { leftOut, players } = ordered({
      candidates: [
        candidate({ playerKey: "466.p.1", dates: [THIRD] }),
        candidate({ playerKey: "466.p.2", designation: "INJ", dates: [THIRD] }),
        candidate({ playerKey: "466.p.3", dates: null }),
        candidate({ playerKey: "466.p.4", dates: [DAYS[1]] }),
        candidate({ playerKey: "466.p.5", dates: [THIRD], clearsOn: FOURTH }),
        candidate({ playerKey: "466.p.6", dates: [THIRD], season: null }),
        candidate({ playerKey: "466.p.7", dates: [THIRD], season: seasonOf({}, 0) }),
        candidate({
          playerKey: "466.p.8",
          dates: [THIRD],
          season: { gamesPlayed: 5, line: lineOf({}) },
        }),
      ],
    });
    expect(players.map(({ playerKey }) => playerKey)).toEqual(["466.p.1"]);
    expect(leftOut.map(({ reason }) => reason)).toEqual([
      "out",
      "schedule-not-read",
      "no-usable-night",
      "no-usable-night",
      "average-not-read",
      "no-games-played",
      "missing-categories",
    ]);
  });

  it("still orders when nothing is left to play but a slot is open", () => {
    const { players } = ordered({
      snapshot: buildSnapshot({
        punts: PUNTS,
        mine: { counted: totalsOf({ pts: 100 }), players: [] },
        theirs: { counted: totalsOf({ pts: 105 }), players: [] },
      }),
      candidates: [candidate({ season: seasonOf({ pts: 10 }, 20), dates: [THIRD] })],
    });
    expect(players[0].gain).toBe(1);
  });
});

describe("planStreaming without an order", () => {
  const none = (overrides: Partial<StreamingInput>) =>
    planStreaming(buildStreaming({ candidates: FIVE, ...overrides }));

  it("says every category is punted", () => {
    const snapshot = buildSnapshot({ punts: everythingBut() });
    expect(none({ snapshot })).toEqual({ kind: "none", reason: "all-punted" });
  });

  it("says there is no forecast, with each category's reason", () => {
    const players = [snapshotPlayer({ dates: null })];
    const snapshot = buildSnapshot({ mine: { counted: totalsOf({}), players } });
    expect(none({ snapshot })).toMatchObject({
      reason: "no-forecast",
      now: { [STAT.pts]: { kind: "unavailable", reason: "schedule-not-read" } },
    });
  });

  it("names the limit that couldn't be read and never guesses one add", () => {
    const weekly = { kind: "unreadable", reason: "cap-missing" } as const;
    expect(none({ balances: { weekly, season: { kind: "unlimited" } } })).toEqual({
      kind: "none",
      reason: "limit-unreadable",
      limits: [{ limit: "weekly", reason: "cap-missing" }],
    });
  });

  it("says no available player has a night that fits", () => {
    expect(none({ candidates: [candidate({ dates: [DAYS[1]] })] })).toEqual({
      kind: "none",
      reason: "no-usable-night",
    });
  });

  it("says the week is settled when nobody can change a chance", () => {
    const snapshot = buildSnapshot({
      punts: PUNTS,
      mine: { counted: totalsOf({ fta: 1e9 }), players: [] },
      theirs: {
        counted: totalsOf({
          ...{ tpm: 900, pts: 9000, reb: 900, ast: 900, stl: 900, blk: 900 },
          ...{ ftm: 900, fta: 1000 },
        }),
        players: [],
      },
    });
    expect(none({ snapshot })).toEqual({ kind: "none", reason: "settled" });
  });
});

describe("gainsByAdds", () => {
  it("takes the best player for each number of adds and never goes below adding nobody", () => {
    const run = { player: 0, from: 0, to: 1 };
    const within = [
      [{ gain: -0.1, runs: [run] }],
      [{ gain: 0.3, runs: [run, run] }],
      [{ gain: 0.3, runs: [run, run] }],
    ];
    expect(gainsByAdds(within)).toEqual([
      { adds: 1, gain: 0, marginalGain: 0, plannedAdds: 0 },
      { adds: 2, gain: 0.3, marginalGain: 0.3, plannedAdds: 2 },
      { adds: 3, gain: 0.3, marginalGain: 0, plannedAdds: 2 },
    ]);
  });
});
