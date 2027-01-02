import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import type { DailyProjection } from "../../../../server/fantasy/basketball-monster/basketball-monster-source";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import { getProjectionHistoryTool } from "../../../../server/mcp/tools/get-projection-history";
import type {
  HistoryRange,
  ProjectionCheckRecord,
  ProjectionSnapshotRecord,
  SupabaseProjectionHistory,
} from "../../../../server/storage/projection-history";

// 12:00 US Eastern on 2026-12-02.
const NOW = Date.parse("2026-12-02T17:00:00.000Z");

function player(bbmId: string, nbaTeam: string, points: number, minutes = 30): DailyProjection {
  return {
    bbmId,
    name: `Player ${bbmId}`,
    nbaTeam,
    positions: ["G"],
    opponent: nbaTeam === "BOS" ? "@NYK" : "BOS",
    minutes,
    injury: null,
    stats: { "2": minutes, "12": points },
  };
}

function snapshot(
  id: string,
  fetchedAt: string,
  slate: string,
  projections: DailyProjection[]
): ProjectionSnapshotRecord {
  return {
    id,
    fetchedAt,
    sha256: id.repeat(64).slice(0, 64),
    header: "name,team",
    rowCount: projections.length,
    slate: { date: slate },
    projections,
  };
}

const SNAPSHOTS = [
  snapshot("a", "2026-11-30T20:00:00.000Z", "2026-11-30", [player("9", "MIA", 10)]),
  snapshot("b", "2026-12-01T15:00:00.000Z", "2026-12-01", [
    player("1", "BOS", 20),
    player("2", "NYK", 15),
  ]),
  snapshot("c", "2026-12-01T22:00:00.000Z", "2026-12-01", [
    player("1", "BOS", 24, 34),
    player("2", "NYK", 15),
  ]),
];

const CHECKS: ProjectionCheckRecord[] = [
  { checkedAt: "2026-11-30T20:00:00.000Z", outcome: "saved", snapshotId: "a" },
  { checkedAt: "2026-12-01T14:30:00.000Z", outcome: "unchanged", snapshotId: "a" },
  { checkedAt: "2026-12-01T15:00:00.000Z", outcome: "saved", snapshotId: "b" },
  { checkedAt: "2026-12-01T21:30:00.000Z", outcome: "unchanged", snapshotId: "b" },
  { checkedAt: "2026-12-01T22:00:00.000Z", outcome: "saved", snapshotId: "c" },
  { checkedAt: "2026-12-02T04:30:00.000Z", outcome: "unavailable", snapshotId: null },
];

const TIP_OFF = "2026-12-02T00:30:00.000Z";

const SCHEDULE = {
  teams: [
    {
      nbaTeam: "BOS",
      games: [
        {
          gameId: "g1",
          date: "2026-12-01",
          opponent: "NYK",
          isHome: false,
          state: { kind: "final", tipOff: TIP_OFF, result: "W", ownScore: 110, opponentScore: 100 },
        },
      ],
    },
    {
      nbaTeam: "NYK",
      games: [
        {
          gameId: "g1",
          date: "2026-12-01",
          opponent: "BOS",
          isHome: true,
          state: { kind: "final", tipOff: TIP_OFF, result: "L", ownScore: 100, opponentScore: 110 },
        },
      ],
    },
  ],
};

function inRange<Item>(items: readonly Item[], time: (item: Item) => string, range: HistoryRange) {
  return items.filter((item) => {
    const at = Date.parse(time(item));
    return at >= range.from.getTime() && at < range.to.getTime();
  });
}

function history(): SupabaseProjectionHistory {
  return {
    readChecks: vi.fn(async (range: HistoryRange) => ({
      items: inRange(CHECKS, (check) => check.checkedAt, range),
      limitReached: false,
    })),
    readSnapshots: vi.fn(async (range: HistoryRange) => ({
      items: inRange(SNAPSHOTS, (item) => item.fetchedAt, range),
      skipped: [],
      lastReadAt: SNAPSHOTS.at(-1)?.fetchedAt ?? null,
      limitReached: false,
    })),
  } as unknown as SupabaseProjectionHistory;
}

function context(projectionHistory: SupabaseProjectionHistory, getSchedule = vi.fn()) {
  const clock = { now: () => NOW };
  const storage = { ownsLeague: async () => true } as unknown as ToolContext["storage"];
  getSchedule.mockResolvedValue(SCHEDULE);
  const source = { getSchedule } as unknown as DailyStatsSource;
  const tool: ToolContext = {
    storage,
    clock,
    leagues: {} as ToolContext["leagues"],
    dailyStats: () => ({ storage, clock, source }),
    today: () => "2026-12-02",
    projectionHistory: () => projectionHistory,
  };
  return { tool, getSchedule };
}

const LEAGUE = "466.l.12345";

/** Runs the changes view as an agent call does: input parsed first, so defaults apply. */
function runReport(input: Record<string, unknown>, tool: ToolContext) {
  return getProjectionHistoryTool.run(
    z.object(getProjectionHistoryTool.input).parse({ view: "changes", ...input }),
    tool
  );
}

describe("get_projection_history, view changes", () => {
  it("reports one day's checks, slate switch, update, gaps and game timing in US Eastern time", async () => {
    const { tool, getSchedule } = context(history());
    const result = (await runReport(
      { leagueKey: LEAGUE, from: "2026-12-01", to: "2026-12-01", detail: "players" },
      tool
    )) as { source: string; days: unknown[] };
    // The schedule reaches back two days before `from`, so the day before can be dated too.
    expect(getSchedule).toHaveBeenCalledWith(LEAGUE, "2026-11-29");
    expect(result.source).toBe("Yahoo Fantasy + Basketball Monster");
    expect(result.days).toEqual([
      {
        date: "2026-12-01",
        checks: { total: 5, byOutcome: { unchanged: 2, saved: 2, unavailable: 1 } },
        updates: 1,
        updatesByLabel: { news: 1, shift: 0, none: 0 },
        slateSwitches: [
          {
            from: "2026-11-30",
            to: "2026-12-01",
            window: { from: "2026-12-01 09:30", to: "2026-12-01 10:00" },
          },
        ],
        gaps: [
          { kind: "missing", from: "2026-11-30 15:00", to: "2026-12-01 09:30", minutes: 1110 },
          { kind: "missing", from: "2026-12-01 10:00", to: "2026-12-01 16:30", minutes: 390 },
          { kind: "missing", from: "2026-12-01 17:00", to: "2026-12-01 23:30", minutes: 390 },
          { kind: "failed", at: "2026-12-01 23:30", outcome: "unavailable" },
        ],
        games: [
          {
            game: "BOS @ NYK",
            tipOff: "2026-12-01 19:30",
            lastChange: { from: "2026-12-01 16:30", to: "2026-12-01 17:00" },
            minutesBeforeTipOff: 150,
            changesAfterTipOff: 0,
          },
        ],
        mostNews: ["Player 1 (BOS): 1 news update"],
        changes: [
          {
            kind: "new-slate",
            window: { from: "2026-12-01 09:30", to: "2026-12-01 10:00", minutes: 30 },
            slate: "2026-12-01",
            previousSlate: "2026-11-30",
            rows: 2,
          },
          {
            kind: "update",
            window: { from: "2026-12-01 16:30", to: "2026-12-01 17:00", minutes: 30 },
            slate: "2026-12-01",
            label: "news",
            playersChanged: 1,
            added: [],
            removed: [],
            players: [
              {
                name: "Player 1",
                nbaTeam: "BOS",
                stats: { MIN: { from: 30, to: 34 }, PTS: { from: 20, to: 24 } },
              },
            ],
            biggestMovers: {
              MIN: [{ name: "Player 1", nbaTeam: "BOS", from: 30, to: 34 }],
              PTS: [{ name: "Player 1", nbaTeam: "BOS", from: 20, to: 24 }],
            },
          },
        ],
      },
    ]);
  });

  it("names skipped stored snapshots in the answer, so missing days never look complete (FAN-262)", async () => {
    const base = history();
    const withSkipped = {
      readChecks: base.readChecks,
      readSnapshots: vi.fn(async (range: HistoryRange) => ({
        items: inRange(SNAPSHOTS, (item) => item.fetchedAt, range),
        skipped: [
          {
            id: "bad-1",
            fetchedAt: "2026-12-01T18:00:00.000Z",
            reason: "stored snapshot could not be read: garbage",
          },
        ],
        lastReadAt: SNAPSHOTS.at(-1)?.fetchedAt ?? null,
        limitReached: false,
      })),
    } as unknown as SupabaseProjectionHistory;
    const { tool } = context(withSkipped);
    const result = (await runReport(
      { leagueKey: LEAGUE, from: "2026-12-01", to: "2026-12-01" },
      tool
    )) as { skippedSnapshots: unknown[] };
    expect(result.skippedSnapshots).toEqual([
      {
        id: "bad-1",
        fetchedAt: "2026-12-01 13:00",
        date: "2026-12-01",
        reason: "stored snapshot could not be read: garbage",
      },
    ]);
  });

  it("gives each change as one line by default, and the most changed players", async () => {
    const { tool } = context(history());
    const result = (await runReport(
      { leagueKey: LEAGUE, from: "2026-12-01", to: "2026-12-01" },
      tool
    )) as { detail: string; days: { changes: unknown[]; mostNews: unknown[] }[] };
    expect(result.detail).toBe("summary");
    expect(result.days[0]?.changes).toEqual([
      "09:30–10:00 (30 min): new slate 2026-11-30 → 2026-12-01, 2 players",
      "16:30–17:00 (30 min): news update, 1 player changed (1 minutes change); biggest Player 1 (BOS) PTS 20 → 24",
    ]);
    expect(result.days[0]?.mostNews).toEqual(["Player 1 (BOS): 1 news update"]);
  });

  it("lists a gap past midnight once, whole, under the day it starts on", async () => {
    const { tool } = context(history());
    const result = (await runReport(
      { leagueKey: LEAGUE, from: "2026-11-30", to: "2026-12-01" },
      tool
    )) as { days: { date: string; gaps: unknown[] }[] };
    const overnight = {
      kind: "missing",
      from: "2026-11-30 15:00",
      to: "2026-12-01 09:30",
      minutes: 1110,
    };
    expect(result.days[0]?.gaps).toContainEqual(overnight);
    expect(result.days[1]?.gaps).not.toContainEqual(overnight);
    expect(result.days[1]?.gaps[0]).toEqual({
      kind: "missing",
      from: "2026-12-01 10:00",
      to: "2026-12-01 16:30",
      minutes: 390,
    });
  });

  it("allows per-player detail for at most 2 days", async () => {
    const { tool } = context(history());
    await expect(
      runReport(
        { leagueKey: LEAGUE, from: "2026-11-30", to: "2026-12-02", detail: "players" },
        tool
      )
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      runReport(
        { leagueKey: LEAGUE, from: "2026-12-01", to: "2026-12-02", detail: "players" },
        tool
      )
    ).resolves.toMatchObject({ detail: "players" });
  });

  it("reads from the start of the day before `from` to the end of `to`, and defaults to the last 7 days", async () => {
    const projectionHistory = history();
    const { tool } = context(projectionHistory);
    const result = (await runReport({ leagueKey: LEAGUE }, tool)) as {
      from: string;
      to: string;
      days: { date: string }[];
    };
    expect([result.from, result.to, result.days.length]).toEqual(["2026-11-26", "2026-12-02", 7]);
    expect(projectionHistory.readChecks).toHaveBeenCalledWith({
      from: new Date("2026-11-25T05:00:00.000Z"),
      to: new Date("2026-12-03T05:00:00.000Z"),
    });
  });

  it("lists today's missing stretch only up to now", async () => {
    const { tool } = context(history());
    const result = (await runReport(
      { leagueKey: LEAGUE, from: "2026-12-02", to: "2026-12-02" },
      tool
    )) as { days: { gaps: unknown[] }[] };
    expect(result.days[0]?.gaps).toEqual([
      { kind: "missing", from: "2026-12-01 23:30", to: "2026-12-02 12:00", minutes: 750 },
    ]);
  });

  it("reads again from just after the last item when a read stops at its cap", async () => {
    const readChecks = vi
      .fn()
      .mockResolvedValueOnce({ items: CHECKS.slice(0, 2), limitReached: true })
      .mockResolvedValueOnce({ items: CHECKS.slice(2), limitReached: false });
    const projectionHistory = {
      ...history(),
      readChecks,
    } as unknown as SupabaseProjectionHistory;
    const { tool } = context(projectionHistory);
    await runReport({ leagueKey: LEAGUE, from: "2026-12-01", to: "2026-12-01" }, tool);
    expect(readChecks).toHaveBeenCalledTimes(2);
    expect(readChecks.mock.calls[1]?.[0]).toEqual({
      from: new Date("2026-12-01T14:30:00.001Z"),
      to: new Date("2026-12-02T05:00:00.000Z"),
    });
  });

  it("refuses rather than cut a report short when the history never stops at the cap", async () => {
    const projectionHistory = {
      ...history(),
      readChecks: vi.fn(async () => ({ items: CHECKS.slice(0, 1), limitReached: true })),
    } as unknown as SupabaseProjectionHistory;
    const { tool } = context(projectionHistory);
    await expect(
      runReport({ leagueKey: LEAGUE, from: "2026-12-01", to: "2026-12-01" }, tool)
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it.each([
    ["more than 30 days", { from: "2026-10-31", to: "2026-11-30" }],
    ["a day after today", { from: "2026-12-01", to: "2026-12-03" }],
    ["dates out of order", { from: "2026-12-02", to: "2026-12-01" }],
  ])("refuses %s before reading anything", async (_, dates) => {
    const projectionHistory = history();
    const { tool, getSchedule } = context(projectionHistory);
    await expect(runReport({ leagueKey: LEAGUE, ...dates }, tool)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(getSchedule).not.toHaveBeenCalled();
    expect(projectionHistory.readChecks).not.toHaveBeenCalled();
  });

  it("allows exactly 30 days, keeping a range over the clocks going back within the read limit", async () => {
    const projectionHistory = history();
    const { tool } = context(projectionHistory);
    const result = (await runReport(
      { leagueKey: LEAGUE, from: "2026-10-31", to: "2026-11-29" },
      tool
    )) as { days: unknown[] };
    expect(result.days).toHaveLength(30);
    // 31 days before the end, an hour after the day before `from` began.
    expect(projectionHistory.readChecks).toHaveBeenCalledWith({
      from: new Date("2026-10-30T05:00:00.000Z"),
      to: new Date("2026-11-30T05:00:00.000Z"),
    });
  });

  it("refuses a league that isn't the user's before reading the history", async () => {
    const projectionHistory = history();
    const { tool } = context(projectionHistory);
    const stranger = {
      ...tool,
      storage: { ownsLeague: async () => false },
    } as unknown as ToolContext;
    await expect(runReport({ leagueKey: LEAGUE }, stranger)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(projectionHistory.readChecks).not.toHaveBeenCalled();
  });
});
