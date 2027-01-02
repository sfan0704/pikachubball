import { describe, expect, it, vi } from "vitest";
import { lineOf, measured, missing, missingLine, type StatLine } from "../../../../shared/domain";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import type { DailyProjection } from "../../../../server/fantasy/basketball-monster/basketball-monster-source";
import type {
  ProjectionSnapshotRecord,
  SupabaseProjectionHistory,
} from "../../../../server/storage/projection-history";
import { fetchRange, readSnapshotsIn } from "../../../../server/mcp/projection-accuracy-games";
import { getProjectionHistoryTool } from "../../../../server/mcp/tools/get-projection-history";
import { buildTeamTable } from "../../../support/builders";

const LEAGUE = "466.l.1";
type Json = Record<string, unknown>;

const line = (minutes: number, points: number, made: number, tried: number): StatLine =>
  lineOf({
    "2": measured(minutes),
    "12": measured(points),
    "4": measured(made),
    "3": measured(tried),
  });

/** A finished game tipping off at 00:30 UTC the next day (7:30 pm Eastern). */
function game(date: string, opponent: string, played: StatLine | null) {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return {
    gameId: `${date}-${opponent}`,
    date,
    opponent,
    isHome: true,
    state: {
      kind: "final",
      tipOff: `${next}T00:30:00.000Z`,
      result: "W",
      ownScore: 110,
      opponentScore: 100,
    },
    minutes: played ? measured(30) : missing("didNotPlay"),
    line: played ?? missingLine("didNotPlay"),
  };
}

const LOGS = {
  "466.p.1": {
    name: "Ann One",
    nbaTeam: "BOS",
    games: [
      game("2026-12-09", "NYK", line(36, 30, 10, 20)),
      game("2026-12-08", "NYK", line(30, 20, 8, 16)),
      game("2026-12-06", "MIA", line(30, 18, 7, 14)),
    ],
  },
  "466.p.2": {
    name: "Bo Two",
    nbaTeam: "NYK",
    games: [game("2026-12-09", "BOS", null), game("2026-12-08", "BOS", line(20, 10, 4, 10))],
  },
  "466.p.3": {
    name: "Cy Three",
    nbaTeam: "MIA",
    games: [game("2026-12-06", "BOS", line(25, 12, 5, 9))],
  },
} as const;

function projection(name: string, nbaTeam: string, opponent: string, points: number) {
  return {
    bbmId: name,
    name,
    nbaTeam,
    positions: ["G"],
    opponent,
    minutes: 30,
    injury: points === 15 ? "Questionable" : null,
    stats: { "2": 30, "12": points, "4": 8, "3": 16, "10": 2 },
  } satisfies DailyProjection;
}

function snapshot(id: string, fetchedAt: string, date: string, rows: DailyProjection[]) {
  return {
    id,
    fetchedAt,
    sha256: id.padEnd(64, "0"),
    header: "id,full_name",
    rowCount: rows.length,
    slate: { date },
    projections: rows,
  } satisfies ProjectionSnapshotRecord;
}

const SNAPSHOTS = [
  snapshot("a", "2026-12-08T15:00:00.000Z", "2026-12-08", [
    projection("Ann One", "BOS", "NYK", 30),
    projection("Bo Two", "NYK", "@BOS", 10),
  ]),
  snapshot("b", "2026-12-08T22:00:00.000Z", "2026-12-08", [
    projection("Ann One", "BOS", "NYK", 22),
    projection("Bo Two", "NYK", "@BOS", 10),
  ]),
  // Fetched after the 12-08 games began: never their prediction.
  snapshot("c", "2026-12-09T03:00:00.000Z", "2026-12-08", [
    projection("Ann One", "BOS", "NYK", 99),
  ]),
  snapshot("d", "2026-12-09T16:00:00.000Z", "2026-12-09", [
    projection("Bo Two", "NYK", "@BOS", 15),
  ]),
];

function setup() {
  const clock = { now: () => Date.parse("2026-12-10T20:00:00.000Z") };
  const storage = { ownsLeague: async () => true } as unknown as ToolContext["storage"];
  const logOf = (playerKey: keyof typeof LOGS) => ({ playerKey, ...LOGS[playerKey] });
  const source = {
    getRosteredGameLogs: vi.fn(async () => ({
      players: [logOf("466.p.1"), logOf("466.p.2")],
      complete: true,
    })),
    getGameLogs: vi.fn(async (_key: string, keys: readonly string[]) => ({
      players: keys.map((key) => {
        const { name: _name, ...log } = logOf(key as keyof typeof LOGS);
        return log;
      }),
    })),
    getPlayerNames: vi.fn(async (_key: string, keys: readonly string[]) => ({
      players: keys.map((key) => ({ playerKey: key, name: LOGS[key as keyof typeof LOGS].name })),
    })),
    getPlayerStats: vi.fn(async (_key: string, period: string, keys: readonly string[]) => ({
      period,
      players: keys.map((playerKey) => ({
        playerKey,
        gamesPlayed: 20,
        line: line(600, 400, 160, 320),
      })),
    })),
  };
  const readSnapshots = vi.fn<
    () => Promise<{
      items: typeof SNAPSHOTS;
      skipped: { id: string; fetchedAt: string; reason: string }[];
      lastReadAt: string | null;
      limitReached: boolean;
    }>
  >(async () => ({
    items: SNAPSHOTS,
    skipped: [],
    lastReadAt: SNAPSHOTS.at(-1)?.fetchedAt ?? null,
    limitReached: false,
  }));
  const history = { readChecks: vi.fn(), readSnapshots } as unknown as SupabaseProjectionHistory;
  const context: ToolContext = {
    storage,
    clock,
    leagues: {
      listLeagues: async () => [],
      getSeason: async () => buildTeamTable([]),
      getWeek: async () => buildTeamTable([{}]),
      getLeagueRules: async () => {
        throw new Error("never read");
      },
    },
    dailyStats: () => ({ storage, clock, source: source as unknown as DailyStatsSource }),
    today: () => "2026-12-10",
    projectionHistory: () => history,
  };
  return { context, source, readSnapshots };
}

async function run(input: Json, context: ToolContext) {
  return (await getProjectionHistoryTool.run(
    { view: "accuracy", ...input } as never,
    context
  )) as Json & {
    byCategory: Record<string, Json>;
    didNotPlay: Json;
    unprojected: { games: number; listed: Json[] };
  };
}

describe("get_projection_history, view accuracy", () => {
  it("names skipped stored snapshots in the answer (FAN-262)", async () => {
    const { context, readSnapshots } = setup();
    readSnapshots.mockResolvedValue({
      items: SNAPSHOTS,
      skipped: [
        {
          id: "bad-1",
          fetchedAt: "2026-12-08T18:00:00.000Z",
          reason: "stored snapshot could not be read: garbage",
        },
      ],
      lastReadAt: SNAPSHOTS.at(-1)?.fetchedAt ?? null,
      limitReached: false,
    });
    const body = await run({ leagueKey: LEAGUE, from: "2026-12-08", to: "2026-12-09" }, context);
    expect(body).toMatchObject({
      snapshots: {
        read: 4,
        complete: true,
        skipped: [
          {
            id: "bad-1",
            fetchedAt: "2026-12-08T18:00:00.000Z",
            reason: "stored snapshot could not be read: garbage",
          },
        ],
      },
    });
  });

  it("judges each game by the last file before tip-off, never one fetched after", async () => {
    const { context, readSnapshots } = setup();
    const body = await run({ leagueKey: LEAGUE, from: "2026-12-08", to: "2026-12-09" }, context);

    expect(readSnapshots).toHaveBeenCalledWith(fetchRange("2026-12-08", "2026-12-09"), [
      expect.objectContaining({ nbaTeam: "BOS" }),
      expect.objectContaining({ nbaTeam: "NYK" }),
    ]);
    expect(body).toMatchObject({
      source: "Yahoo Fantasy + Basketball Monster",
      from: "2026-12-08",
      to: "2026-12-09",
      scoredGames: 2,
      smallSample: true,
      players: { rostered: 2, rosterComplete: true, added: 0 },
      snapshots: { read: 4, undated: 0, complete: true, skipped: [] },
      datesWithoutSnapshot: [],
    });
    // Ann: 22 projected, 20 scored; Bo: 10 and 10.
    expect(body.byCategory["12"]).toMatchObject({ games: 2, meanAbsoluteError: 1, bias: 1 });
    expect(body.byCategory["5"]).toMatchObject({ projectedRatio: 0.5, actualRatio: 0.462 });
    expect(body.byCategory["11"]).toBeUndefined();
    // The game lines here carry no threes, so they are unknown, never scored as 0.
    expect(body.byCategory["10"]).toMatchObject({ games: 0, meanAbsoluteError: null });
    expect(body.didNotPlay).toMatchObject({
      games: 1,
      rate: 0.333,
      listed: [
        { playerKey: "466.p.2", date: "2026-12-09", injury: "Questionable", name: "Bo Two" },
      ],
    });
    expect(body.unprojected).toEqual({
      games: 1,
      listed: [
        {
          playerKey: "466.p.1",
          date: "2026-12-09",
          reason: "not-in-basketball-monster",
          name: "Ann One",
        },
      ],
    });
  });

  it("uses the slate's first file when asked", async () => {
    const { context } = setup();
    const body = await run(
      { leagueKey: LEAGUE, from: "2026-12-08", to: "2026-12-08", snapshot: "firstOfSlate" },
      context
    );
    // Ann: 30 projected, 20 scored; Bo: 10 and 10.
    expect(body.byCategory["12"]).toMatchObject({ meanAbsoluteError: 5, bias: 5 });
  });

  it("compares with the season average to date and the last-10 average", async () => {
    const { context } = setup();
    const body = await run({ leagueKey: LEAGUE, from: "2026-12-08", to: "2026-12-08" }, context);
    // Ann before 12-08: season (400 − 30 − 20) / 18 = 19.44 (off 0.56); last 10 = 18 (off 2).
    // Bo before 12-08: season (400 − 10) / 19 = 20.53 (off 10.53); no earlier game in the log.
    expect(body.byCategory["12"]).toMatchObject({
      versusSeasonAverage: { games: 2, baselineMeanAbsoluteError: 5.541 },
      versusLast10Average: { games: 1, baselineMeanAbsoluteError: 2, errorRatio: 1 },
    });
  });

  it("adds listed players who aren't rostered, reading only them", async () => {
    const { context, source } = setup();
    const body = await run(
      {
        leagueKey: LEAGUE,
        from: "2026-12-06",
        to: "2026-12-06",
        playerKeys: ["466.p.3", "466.p.1"],
      },
      context
    );
    expect(source.getGameLogs).toHaveBeenCalledWith(LEAGUE, ["466.p.3"]);
    expect(source.getPlayerNames).toHaveBeenCalledWith(LEAGUE, ["466.p.3"]);
    expect(body.players).toEqual({ rostered: 2, rosterComplete: true, added: 1 });
    expect(body.datesWithoutSnapshot).toEqual(["2026-12-06"]);
  });

  it("defaults to the 30 dates ending yesterday", async () => {
    const { context } = setup();
    const body = await run({ leagueKey: LEAGUE }, context);
    expect(body).toMatchObject({ from: "2026-11-10", to: "2026-12-09" });
  });

  it.each([
    [{ from: "2026-12-09", to: "2026-12-08" }],
    [{ from: "2026-11-01", to: "2026-12-08" }],
    [{ to: "2026-12-11" }],
    [{ playerKeys: ["465.p.1"] }],
  ])("refuses %o before reading anything", async (input) => {
    const { context, source } = setup();
    await expect(run({ leagueKey: LEAGUE, ...input }, context)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(source.getRosteredGameLogs).not.toHaveBeenCalled();
  });
});

describe("readSnapshotsIn", () => {
  const range = fetchRange("2026-12-01", "2026-12-30");

  it("covers the day before the first date to the morning after the last, 31 days in all", () => {
    expect(range).toEqual({
      from: new Date("2026-11-30T12:00:00.000Z"),
      to: new Date("2026-12-31T12:00:00.000Z"),
    });
  });

  it("reads again after the last snapshot of each full page", async () => {
    const readSnapshots = vi
      .fn()
      .mockResolvedValueOnce({
        items: SNAPSHOTS.slice(0, 2),
        skipped: [],
        lastReadAt: SNAPSHOTS[1]?.fetchedAt ?? null,
        limitReached: true,
      })
      .mockResolvedValueOnce({
        items: SNAPSHOTS.slice(2),
        skipped: [],
        lastReadAt: SNAPSHOTS.at(-1)?.fetchedAt ?? null,
        limitReached: false,
      });
    const history = { readChecks: vi.fn(), readSnapshots } as unknown as SupabaseProjectionHistory;
    const read = await readSnapshotsIn(history, range, []);
    expect(read).toEqual({ snapshots: SNAPSHOTS, skipped: [], complete: true });
    expect(readSnapshots).toHaveBeenLastCalledWith(
      { from: new Date("2026-12-08T22:00:00.001Z"), to: range.to },
      []
    );
  });

  it("pages past a full page of skipped rows to the good rows after it (FAN-262)", async () => {
    const skipped = [
      {
        id: "bad-1",
        fetchedAt: "2026-12-05T00:00:00.000Z",
        reason: "stored snapshot could not be read: garbage",
      },
    ];
    const readSnapshots = vi
      .fn()
      .mockResolvedValueOnce({
        items: [],
        skipped,
        lastReadAt: "2026-12-05T00:00:00.000Z",
        limitReached: true,
      })
      .mockResolvedValueOnce({
        items: SNAPSHOTS,
        skipped: [],
        lastReadAt: SNAPSHOTS.at(-1)?.fetchedAt ?? null,
        limitReached: false,
      });
    const history = { readChecks: vi.fn(), readSnapshots } as unknown as SupabaseProjectionHistory;
    const read = await readSnapshotsIn(history, range, []);
    expect(read.snapshots).toEqual(SNAPSHOTS);
    expect(read.skipped).toEqual(skipped);
    expect(read.complete).toBe(true);
    expect(readSnapshots).toHaveBeenLastCalledWith(
      { from: new Date("2026-12-05T00:00:00.001Z"), to: range.to },
      []
    );
  });

  it("stops after 5 full pages and says the read is incomplete", async () => {
    const readSnapshots = vi.fn(async () => ({
      items: SNAPSHOTS.slice(0, 1),
      skipped: [],
      lastReadAt: SNAPSHOTS[0]?.fetchedAt ?? null,
      limitReached: true,
    }));
    const history = { readChecks: vi.fn(), readSnapshots } as unknown as SupabaseProjectionHistory;
    const read = await readSnapshotsIn(history, range, []);
    expect(readSnapshots).toHaveBeenCalledTimes(5);
    expect(read.complete).toBe(false);
  });
});
