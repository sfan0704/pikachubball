import { describe, expect, it } from "vitest";
import { dataFingerprint } from "../../../../server/mcp/report-section";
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

/** A centre, a guard who plays twice, a guard with no game, an injured star and an IL player. */
const MY_TEAM: TestPlayer[] = [
  { id: 1, slot: "C", nbaTeam: "BOS", rosteredPercent: 99, line: { pts: 20, reb: 10 } },
  { id: 2, slot: "G", nbaTeam: "NYK", positions: ["PG"], line: { pts: 6, reb: 2, ast: 1 } },
  { id: 3, slot: "BN", nbaTeam: "UTA", positions: ["PG"], rosteredPercent: null },
  { id: 4, slot: "BN", nbaTeam: "BOS", injury: "O", line: { pts: 25, reb: 9, ast: 8 } },
  { id: 5, slot: "IL", nbaTeam: "BOS", injury: "INJ", line: { pts: 1, reb: 0, ast: 0 } },
];

const LEAGUE_BASE: TestLeague = {
  mine: MY_TEAM,
  theirs: [{ id: 6, slot: "C", nbaTeam: "BOS", line: { pts: 24, reb: 8, to: 4 } }],
  available: [{ id: 10, nbaTeam: "MIA", positions: ["PG"], line: { pts: 22, reb: 6 } }],
  schedule: { BOS: [WED, FRI], NYK: [THU, FRI], MIA: [WED, FRI, SUN], UTA: [] },
};

interface Games {
  readonly count: number;
  readonly dates: string[];
}

interface RosterRow {
  readonly playerKey: string;
  readonly rosteredPercent: number | null;
  readonly seasonScore: number | null;
  readonly gamesLeft: Games | null;
  readonly lineupGamesLeft: Games | null;
}

interface Body {
  readonly addsCount: object;
  readonly openRosterSpots: number | null;
  readonly rosterFacts: { lineupGames: string; players: RosterRow[] };
  readonly availableThisSeason: { players: { score: number }[] };
}

const section = (more: Partial<TestLeague> = {}, punts: string[] = []) => {
  const league = { ...LEAGUE_BASE, ...more };
  return actionsSection(
    {
      leagueKey: LEAGUE,
      teamKey: MINE,
      punts: new Set(punts),
      table: tableOf(league),
      reportDate: "2026-11-10",
    },
    contextOf(league)
  );
};

const run = async (more: Partial<TestLeague> = {}, punts: string[] = []) =>
  (await section(more, punts)).body as Body;

describe("the user's own players", () => {
  it("are listed in roster order with their numbers, not ranked", async () => {
    const { rosterFacts } = await run();
    expect(rosterFacts.players.map((row) => row.playerKey)).toEqual([1, 2, 3, 4, 5].map(playerKey));
    expect(rosterFacts).toMatchObject({ id: `${MINE}.roster`, status: "verified" });
    expect(rosterFacts.players[0]).toMatchObject({
      name: "Player 1",
      nbaTeam: "BOS",
      eligiblePositions: ["C"],
      selectedPosition: "C",
      inInjuredSlot: false,
      injury: null,
      rosteredPercent: 99,
      gamesPlayed: 10,
      averages: { [STAT.pts]: { value: 20 } },
      last14: { gamesPlayed: 5, averages: { [STAT.pts]: { value: 20 } } },
    });
    expect(rosterFacts.players[4]).toMatchObject({
      selectedPosition: "IL",
      inInjuredSlot: true,
      injury: { designation: "INJ" },
    });
  });

  it("give null for a player Yahoo says is rostered in under 1% of leagues, never 0", async () => {
    const { rosterFacts } = await run();
    expect(rosterFacts.players[2].rosteredPercent).toBeNull();
  });

  it("score on the same scale as the available players", async () => {
    const [mine, twin] = [MY_TEAM[0], { ...MY_TEAM[0], id: 11 }];
    const body = await run({ mine: [mine, MY_TEAM[1]], available: [twin] });
    expect(body.rosterFacts.players[0].seasonScore).toBe(body.availableThisSeason.players[0].score);
  });

  it("leave punted categories out of the score only", async () => {
    const more = MY_TEAM.map((p) => ({ ...p, line: { ...p.line, reb: p.id * 3 } }));
    const scores = ({ rosterFacts }: Body) => rosterFacts.players.map((row) => row.seasonScore);
    const punting = await run({}, [STAT.reb]);
    expect(scores(punting)).toEqual(scores(await run({ mine: more }, [STAT.reb])));
    expect(punting.rosterFacts.players[0]).toMatchObject({
      averages: { [STAT.reb]: { value: 10 } },
    });
  });

  it("show every game left, and which of them fit a starting slot", async () => {
    const { rosterFacts } = await run();
    expect(rosterFacts.lineupGames).toBe("estimate");
    expect(
      rosterFacts.players.map((row) => [row.gamesLeft?.dates, row.lineupGamesLeft?.dates])
    ).toEqual([
      [
        [WED, FRI],
        [WED, FRI],
      ],
      [
        [THU, FRI],
        [THU, FRI],
      ],
      [[], []],
      [[WED, FRI], []],
      [[WED, FRI], []],
    ]);
  });

  it("say games are unknown when the schedule lacks one of their teams", async () => {
    const { BOS: _bos, ...schedule } = LEAGUE_BASE.schedule;
    const { rosterFacts } = await run({ schedule });
    expect(rosterFacts.lineupGames).toBe("not-checked");
    expect(rosterFacts.players[0]).toMatchObject({ gamesLeft: null, lineupGamesLeft: null });
    expect(rosterFacts.players[1]).toMatchObject({
      gamesLeft: { dates: [THU, FRI] },
      lineupGamesLeft: null,
    });
  });

  it("have null numbers, not zeros, when their games weren't read", async () => {
    const { rosterFacts } = await run({ rosteredNotRead: [2] });
    expect(rosterFacts.players[1]).toMatchObject({
      gamesPlayed: null,
      minutesPerGame: null,
      averages: null,
      seasonScore: null,
      last14: { gamesPlayed: null, averages: null, score: null },
    });
  });

  it("are an empty list with nobody on the roster", async () => {
    const { rosterFacts, openRosterSpots } = await run({ mine: [] });
    expect(rosterFacts.players).toEqual([]);
    expect(openRosterSpots).toBe(4);
  });

  it("change the fingerprint when a rostered percentage changes", async () => {
    const mine = MY_TEAM.map((p) => (p.id === 1 ? { ...p, rosteredPercent: 98 } : p));
    const [before, after] = await Promise.all([section(), section({ mine })]);
    expect(dataFingerprint(before.data)).not.toBe(dataFingerprint(after.data));
  });
});

describe("open roster spots", () => {
  it("leave injured slots out, and are unknown with a slot the app doesn't know", async () => {
    const unknownSlot = { position: "X", count: 1, kind: null, fits: null };
    expect((await run()).openRosterSpots).toBe(0);
    expect((await run({ mine: MY_TEAM.slice(1) })).openRosterSpots).toBe(1);
    expect((await run({ slots: [...SLOTS, unknownSlot] })).openRosterSpots).toBeNull();
  });
});

describe("when an add starts to count", () => {
  it("is the same day when Yahoo's settings show it, and not checked otherwise", async () => {
    expect((await run()).addsCount).toMatchObject({ status: "verified", from: "same-day" });
    expect((await run({ addsCountSameDay: null })).addsCount).toMatchObject({
      status: "not-checked",
      from: null,
    });
  });
});
