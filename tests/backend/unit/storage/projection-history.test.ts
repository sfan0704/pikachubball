import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TeamGameDates } from "../../../../shared/domain";
import {
  MAX_SNAPSHOTS_PER_READ,
  SupabaseProjectionHistory,
} from "../../../../server/storage/projection-history";

// Made-up players and ids, in Basketball Monster's column layout.
const FILE = readFileSync(
  new URL("../../fixtures/basketball-monster/daily-projections.csv", import.meta.url),
  "utf8"
);
const SNAPSHOT_ID = "c0000000-0000-4000-8000-000000000001";

/** The fixture file's eight games, all on 2026-12-01, listed from one side. */
const SCHEDULE: readonly TeamGameDates[] = [
  ["BOS", "CHA"],
  ["MIA", "BKN"],
  ["NYK", "PHI"],
  ["UTA", "SAC"],
  ["WAS", "TOR"],
  ["GSW", "MEM"],
  ["SAS", "POR"],
  ["DET", "CLE"],
].map(([nbaTeam, opponent]) => ({ nbaTeam, games: [{ date: "2026-12-01", opponent }] }));

const DEC_1 = { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2026-12-02T00:00:00Z") };

function historyAnswering(data: unknown, error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data, error });
  return { rpc, history: new SupabaseProjectionHistory({ rpc } as unknown as SupabaseClient) };
}

function snapshotRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SNAPSHOT_ID,
    fetched_at: "2026-12-01T20:00:00+00:00",
    sha256: "a".repeat(64),
    header: FILE.split("\n")[0],
    row_count: 13,
    body_gzip_base64: gzipSync(FILE).toString("base64"),
    ...overrides,
  };
}

describe("projection history reader", () => {
  it("reads the checks in a range through the owner-only function", async () => {
    const { rpc, history } = historyAnswering([
      { checked_at: "2026-12-01T15:00:00+00:00", outcome: "saved", snapshot_id: SNAPSHOT_ID },
      { checked_at: "2026-12-01T15:10:00+00:00", outcome: "unavailable", snapshot_id: null },
    ]);

    const page = await history.readChecks(DEC_1);

    expect(rpc).toHaveBeenCalledWith("read_projection_checks", {
      p_from: "2026-12-01T00:00:00.000Z",
      p_to: "2026-12-02T00:00:00.000Z",
    });
    expect(page).toEqual({
      items: [
        { checkedAt: "2026-12-01T15:00:00.000Z", outcome: "saved", snapshotId: SNAPSHOT_ID },
        { checkedAt: "2026-12-01T15:10:00.000Z", outcome: "unavailable", snapshotId: null },
      ],
      limitReached: false,
    });
  });

  it("unzips and parses each snapshot and dates it by its games", async () => {
    const { rpc, history } = historyAnswering([snapshotRow()]);

    const page = await history.readSnapshots(DEC_1, SCHEDULE);

    expect(rpc).toHaveBeenCalledWith("read_projection_snapshots", {
      p_from: "2026-12-01T00:00:00.000Z",
      p_to: "2026-12-02T00:00:00.000Z",
      p_limit: MAX_SNAPSHOTS_PER_READ,
    });
    const [snapshot] = page.items;
    expect(snapshot).toMatchObject({
      id: SNAPSHOT_ID,
      fetchedAt: "2026-12-01T20:00:00.000Z",
      rowCount: 13,
      slate: { date: "2026-12-01" },
    });
    expect(snapshot?.projections).toHaveLength(13);
    expect(snapshot?.projections[0]).toMatchObject({ name: "Dennis Schroder", opponent: "@BOS" });
    expect(page.limitReached).toBe(false);
  });

  it("dates by the games, not the fetch time: an after-midnight fetch is last night's slate", async () => {
    const { history } = historyAnswering([snapshotRow({ fetched_at: "2026-12-02T05:30:00Z" })]);

    const page = await history.readSnapshots(DEC_1, SCHEDULE);

    expect(page.items[0]?.slate).toEqual({ date: "2026-12-01" });
  });

  it("says when a read stopped at the per-read cap", async () => {
    const rows = Array.from({ length: MAX_SNAPSHOTS_PER_READ }, () => snapshotRow());
    const { history } = historyAnswering(rows);

    expect((await history.readSnapshots(DEC_1, SCHEDULE)).limitReached).toBe(true);
  });

  it("refuses a range over 31 days or out of order without asking the database", async () => {
    const { rpc, history } = historyAnswering([]);
    const tooLong = {
      from: new Date("2026-11-01T00:00:00Z"),
      to: new Date("2026-12-02T00:00:01Z"),
    };

    await expect(history.readChecks(tooLong)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      history.readSnapshots({ from: DEC_1.to, to: DEC_1.from }, SCHEDULE)
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("fails with the database code only, and on rows that aren't what the function returns", async () => {
    await expect(
      historyAnswering(null, { code: "42501", message: "secret detail" }).history.readChecks(DEC_1)
    ).rejects.toThrow("Supabase projection checks read failed (42501)");
    await expect(
      historyAnswering(null, { message: "no code" }).history.readSnapshots(DEC_1, SCHEDULE)
    ).rejects.toThrow("Supabase projection snapshots read failed (unknown)");
    await expect(
      historyAnswering([
        { checked_at: "yesterday", outcome: "saved", snapshot_id: null },
      ]).history.readChecks(DEC_1)
    ).rejects.toThrow();
    // A stored snapshot row that isn't what the function returns is skipped
    // and reported, not allowed to fail the range (FAN-262).
    const page = await historyAnswering([
      snapshotRow({ sha256: "not-a-hash" }),
    ]).history.readSnapshots(DEC_1, SCHEDULE);
    expect(page.items).toEqual([]);
    expect(page.skipped).toHaveLength(1);
    expect(page.skipped[0]).toMatchObject({
      id: SNAPSHOT_ID,
      fetchedAt: "2026-12-01T20:00:00.000Z",
    });
  });

  it("skips one unreadable stored file and returns the rest, naming the skipped row (FAN-262)", async () => {
    const broken = gzipSync("id,team\n1,BOS\n").toString("base64");
    const badId = "c0000000-0000-4000-8000-000000000002";
    const { history } = historyAnswering([
      snapshotRow({ fetched_at: "2026-12-01T15:00:00+00:00" }),
      snapshotRow({ id: badId, fetched_at: "2026-12-01T18:00:00+00:00", body_gzip_base64: broken }),
      snapshotRow({
        id: "c0000000-0000-4000-8000-000000000003",
        fetched_at: "2026-12-01T22:00:00+00:00",
      }),
    ]);

    const page = await history.readSnapshots(DEC_1, SCHEDULE);

    expect(page.items).toHaveLength(2);
    expect(page.skipped).toHaveLength(1);
    expect(page.skipped[0]?.id).toBe(badId);
    expect(page.skipped[0]?.fetchedAt).toBe("2026-12-01T18:00:00.000Z");
    expect(page.skipped[0]?.reason).toContain("stored snapshot could not be read");
    expect(page.lastReadAt).toBe("2026-12-01T22:00:00.000Z");
  });

  it("all rows bad returns empty with every row named; no rows is empty with none skipped", async () => {
    const broken = gzipSync("garbage").toString("base64");
    const allBad = await historyAnswering([
      snapshotRow({ body_gzip_base64: broken }),
      snapshotRow({
        id: "c0000000-0000-4000-8000-000000000002",
        fetched_at: "2026-12-01T22:00:00+00:00",
        body_gzip_base64: broken,
      }),
    ]).history.readSnapshots(DEC_1, SCHEDULE);
    expect(allBad.items).toEqual([]);
    expect(allBad.skipped).toHaveLength(2);
    expect(allBad.lastReadAt).toBe("2026-12-01T22:00:00.000Z");

    const none = await historyAnswering([]).history.readSnapshots(DEC_1, SCHEDULE);
    expect(none).toEqual({ items: [], skipped: [], lastReadAt: null, limitReached: false });
  });
});
