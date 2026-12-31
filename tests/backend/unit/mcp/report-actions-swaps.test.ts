import { describe, expect, it } from "vitest";
import { actionsSection } from "../../../../server/mcp/tools/report-actions";
import { STAT } from "../../../support/builders";
import {
  contextOf,
  LEAGUE,
  MINE,
  playerKey,
  SLOTS,
  tableOf,
  type TestLeague,
  type TestPlayer,
} from "../../../support/report-actions";

const [WED, THU, FRI, SUN] = ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-15"];

/** A good centre, a weak guard who plays twice, a weaker guard with no game, and an injured star. */
const MY_TEAM: TestPlayer[] = [
  { id: 1, slot: "C", nbaTeam: "BOS", line: { pts: 20, reb: 10 } },
  { id: 2, slot: "G", nbaTeam: "NYK", positions: ["PG"], line: { pts: 6, reb: 2, ast: 1 } },
  { id: 3, slot: "BN", nbaTeam: "UTA", positions: ["PG"], line: { pts: 2, reb: 1, ast: 0 } },
  { id: 4, slot: "BN", nbaTeam: "BOS", injury: "O", line: { pts: 25, reb: 9, ast: 8 } },
  { id: 5, slot: "IL", nbaTeam: "BOS", injury: "INJ", line: { pts: 1, reb: 0, ast: 0 } },
];

/** A scoring guard who plays three times. */
const SCORER: TestPlayer = {
  id: 10,
  nbaTeam: "MIA",
  positions: ["PG"],
  line: { pts: 22, reb: 6, ast: 7, stl: 2 },
};

const LEAGUE_BASE: TestLeague = {
  mine: MY_TEAM,
  theirs: [
    { id: 6, slot: "C", nbaTeam: "BOS", line: { pts: 24, reb: 8, to: 4 } },
    { id: 7, slot: "G", nbaTeam: "MIA", line: { pts: 14, ast: 9, fgm: 4, tpm: 3, stl: 2, blk: 1 } },
  ],
  available: [SCORER],
  schedule: { BOS: [WED, FRI], NYK: [THU, FRI], MIA: [WED, FRI, SUN], UTA: [] },
};

interface DropRow {
  readonly playerKey: string;
  readonly inInjuredSlot: boolean;
  readonly injury: string | null;
  readonly lineupGamesLeft: { count: number; dates: string[] } | null;
}

interface SwapRow {
  readonly gain: number;
  readonly add: { playerKey: string; owner: object };
  readonly drop: { playerKey: string } | null;
  readonly change: Record<string, number>;
}

interface Body {
  readonly addsCount: object;
  readonly dropOrder: { lineupGames: string; players: DropRow[]; unranked: object[] };
  readonly swapComparison: {
    status: string;
    result: string;
    reason: string | null;
    openRosterSpots: number | null;
    swaps: SwapRow[];
  };
}

const run = async (more: Partial<TestLeague> = {}, punts: string[] = []) => {
  const league = { ...LEAGUE_BASE, ...more };
  const { body } = await actionsSection(
    {
      leagueKey: LEAGUE,
      teamKey: MINE,
      punts: new Set(punts),
      table: tableOf(league),
      reportDate: "2026-11-10",
    },
    contextOf(league)
  );
  return body as Body;
};

describe("the drop order", () => {
  it("ranks the roster weakest first and marks injured and IL players", async () => {
    const { dropOrder } = await run();
    expect(dropOrder.players.map((row) => row.playerKey)).toEqual([5, 3, 2, 1, 4].map(playerKey));
    expect(dropOrder.players[0]).toMatchObject({
      rank: 1,
      basis: "season-and-last14",
      injury: "INJ",
      inInjuredSlot: true,
      last14Games: 5,
    });
    expect(dropOrder.players[4]).toMatchObject({ injury: "O", inInjuredSlot: false });
  });

  it("counts only games left that fit a starting slot", async () => {
    const { dropOrder } = await run();
    const games = Object.fromEntries(
      dropOrder.players.map((row) => [row.playerKey, row.lineupGamesLeft?.dates])
    );
    expect(games).toEqual({
      [playerKey(1)]: [WED, FRI],
      [playerKey(2)]: [THU, FRI],
      [playerKey(3)]: [],
      [playerKey(4)]: [],
      [playerKey(5)]: [],
    });
  });

  it("ignores punted categories", async () => {
    const strength = ({ dropOrder }: Body) =>
      dropOrder.players.map((row) => (row as unknown as { strength: number }).strength);
    const without = (await run({}, [STAT.reb])) as Body;
    const more = MY_TEAM.map((p) => ({ ...p, line: { ...p.line, reb: p.id * 3 } }));
    expect(strength(without)).toEqual(strength(await run({ mine: more }, [STAT.reb])));
  });
});

describe("the swap comparison", () => {
  it("puts the best swap first and says it beats keeping the add", async () => {
    const { swapComparison } = await run();
    expect(swapComparison).toMatchObject({
      id: `${MINE}.swap`,
      status: "estimate",
      result: "yes",
      reason: null,
      openRosterSpots: 0,
      leftOut: "Keeper prices and value after this week",
    });
    expect(swapComparison.swaps.map(({ drop }) => drop?.playerKey)).toEqual(
      [3, 2, 1].map(playerKey)
    );
    // The guard already there keeps Thursday; Friday goes to the better guard.
    expect(swapComparison.swaps[0]).toMatchObject({
      add: { playerKey: playerKey(10), name: "Player 10", owner: { kind: "freeAgent" } },
      addedGames: 3,
      lostGames: 0,
      change: { [STAT.pts]: 22 * 3 - 6 },
    });
  });

  it("leaves punted categories out of the change and the gain", async () => {
    const { swapComparison } = await run({}, [STAT.pts]);
    expect(swapComparison.swaps[0].change).not.toHaveProperty(STAT.pts);
    expect(swapComparison.swaps[0].change).toHaveProperty(STAT.reb);
  });

  it("counts a waiver player from the day they clear", async () => {
    const ownership = { kind: "waivers", clearsOn: SUN } as const;
    const { swapComparison } = await run({ available: [{ ...SCORER, ownership }] });
    expect(swapComparison.swaps[0]).toMatchObject({ add: { owner: ownership }, addedGames: 1 });
  });

  it("needs no drop with an open roster spot", async () => {
    const { swapComparison } = await run({ mine: MY_TEAM.filter(({ id }) => id !== 3) });
    expect(swapComparison.openRosterSpots).toBe(1);
    expect(swapComparison.swaps.map(({ drop }) => drop)).toEqual([null]);
  });

  it("says to keep the add with none left or nothing worth it", async () => {
    expect((await run({ addsUsed: 4 })).swapComparison).toMatchObject({
      result: "no",
      reason: "no-adds-left",
    });
    expect((await run({ available: [] })).swapComparison).toMatchObject({
      result: "no",
      reason: "gain-too-small",
      swaps: [],
    });
  });

  it("isn't checked without an opponent or a known lineup", async () => {
    const { BOS: _bos, ...schedule } = LEAGUE_BASE.schedule;
    const unknownSlot = { position: "X", count: 1, kind: null, fits: null };
    const [bye, noSchedule, slot] = await Promise.all([
      run({ noOpponent: true }),
      run({ schedule }),
      run({ slots: [...SLOTS, unknownSlot] }),
    ]);
    expect(bye.swapComparison).toMatchObject({ status: "not-checked", reason: "no-opponent" });
    expect(noSchedule.swapComparison).toMatchObject({
      result: "not-checked",
      reason: "lineup-unknown",
    });
    expect(noSchedule.dropOrder.lineupGames).toBe("not-checked");
    expect(noSchedule.dropOrder.players[0].lineupGamesLeft).toBeNull();
    expect(slot.swapComparison.openRosterSpots).toBeNull();
  });
});

describe("when an add starts to count", () => {
  it("is the same day when Yahoo's settings show it", async () => {
    expect((await run()).addsCount).toMatchObject({ status: "verified", from: "same-day" });
  });

  it("is not checked otherwise, and neither is the comparison", async () => {
    const { addsCount, swapComparison } = await run({ addsCountSameDay: null });
    expect(addsCount).toMatchObject({ status: "not-checked", from: null });
    expect(swapComparison).toMatchObject({ result: "not-checked", reason: "add-start-unknown" });
  });
});
