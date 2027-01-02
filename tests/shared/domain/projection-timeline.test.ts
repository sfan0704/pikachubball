import { describe, expect, it } from "vitest";
import {
  checkGaps,
  easternDayOf,
  projectionChanges,
  tipOffTimings,
  type ProjectionRow,
  type TimelineCheck,
  type TimelineSnapshot,
} from "../../../shared/domain";

const MINUTE = 60_000;

function row(bbmId: string, nbaTeam: string, points: number): ProjectionRow {
  return {
    bbmId,
    name: `Player ${bbmId}`,
    nbaTeam,
    opponent: "X",
    injury: null,
    stats: { "12": points },
  };
}

function snapshot(
  id: string,
  fetchedAt: string,
  slate: string | null,
  rows: readonly ProjectionRow[]
): TimelineSnapshot {
  return { id, fetchedAt, slate, rows };
}

function check(
  checkedAt: string,
  outcome: TimelineCheck["outcome"],
  snapshotId: string | null = null
): TimelineCheck {
  return { checkedAt, outcome, snapshotId };
}

const NIGHT_1 = [row("1", "BOS", 20), row("2", "NYK", 15), row("3", "LAL", 25)];
const NIGHT_1_UPDATED = [row("1", "BOS", 22), row("2", "NYK", 15), row("3", "LAL", 25)];
const NIGHT_2 = [row("4", "MIA", 18)];

describe("projectionChanges", () => {
  const baseline = snapshot("a", "2026-12-01T15:00:00.000Z", "2026-12-01", NIGHT_1);
  const update = snapshot("b", "2026-12-01T20:00:10.000Z", "2026-12-01", NIGHT_1_UPDATED);
  const nextSlate = snapshot("c", "2026-12-02T06:30:05.000Z", "2026-12-02", NIGHT_2);
  const checks = [
    check("2026-12-01T19:30:00.000Z", "unchanged", "a"),
    check("2026-12-01T19:45:00.000Z", "unavailable"),
    check("2026-12-01T20:00:00.000Z", "saved", "b"),
    check("2026-12-02T06:00:00.000Z", "unchanged", "b"),
    check("2026-12-02T06:30:00.000Z", "saved", "c"),
  ];

  it("places each change between the last check that read the file and the check that saw it", () => {
    const [first, second] = projectionChanges(checks, [update, nextSlate], baseline);
    // The failed check at 19:45 didn't read the file, so the window reaches back to 19:30.
    expect(first).toMatchObject({
      kind: "update",
      seenAt: "2026-12-01T20:00:00.000Z",
      windowStart: "2026-12-01T19:30:00.000Z",
      slate: "2026-12-01",
      previousSlate: "2026-12-01",
    });
    expect(first?.diff?.changed.map((change) => change.bbmId)).toEqual(["1"]);
    expect([...(first?.teams ?? [])]).toEqual(["BOS"]);
    expect(second).toMatchObject({
      kind: "new-slate",
      seenAt: "2026-12-02T06:30:00.000Z",
      windowStart: "2026-12-02T06:00:00.000Z",
      slate: "2026-12-02",
      previousSlate: "2026-12-01",
    });
    expect([...(second?.teams ?? [])]).toEqual(["MIA"]);
  });

  it("marks the first version with nothing before it as first-seen, with no diff", () => {
    const [first] = projectionChanges(checks, [baseline], null);
    expect(first).toMatchObject({ kind: "first-seen", diff: null, windowStart: null });
    expect([...(first?.teams ?? [])].sort()).toEqual(["BOS", "LAL", "NYK"]);
  });

  it("widens the window past an unreadable version between two readable ones", () => {
    // v1 saved 15:00, v2 saved 16:00 but unreadable, unchanged 17:00, v3
    // saved 18:00: part of the v1-to-v3 change may have arrived with v2, so
    // the window starts at 15:00, not at the 17:00 re-confirmation of v2.
    const v1 = snapshot("v1", "2026-12-01T15:00:00.000Z", "2026-12-01", NIGHT_1);
    const v3 = snapshot("v3", "2026-12-01T18:00:00.000Z", "2026-12-01", NIGHT_1_UPDATED);
    const timelineChecks = [
      check("2026-12-01T15:00:00.000Z", "saved", "v1"),
      check("2026-12-01T16:00:00.000Z", "saved", "v2"),
      check("2026-12-01T17:00:00.000Z", "unchanged", "v2"),
      check("2026-12-01T18:00:00.000Z", "saved", "v3"),
    ];
    const [change] = projectionChanges(timelineChecks, [v3], v1, [
      { id: "v2", fetchedAt: "2026-12-01T16:00:00.000Z" },
    ]);
    expect(change).toMatchObject({
      seenAt: "2026-12-01T18:00:00.000Z",
      windowStart: "2026-12-01T15:00:00.000Z",
    });
  });

  it("widens the first window past an unreadable version right before it", () => {
    const first = snapshot("v2", "2026-12-01T16:00:00.000Z", "2026-12-01", NIGHT_1);
    const timelineChecks = [
      check("2026-12-01T14:00:00.000Z", "unchanged", "v0"),
      check("2026-12-01T15:00:00.000Z", "saved", "v1"),
      check("2026-12-01T15:30:00.000Z", "unchanged", "v1"),
      check("2026-12-01T16:00:00.000Z", "saved", "v2"),
    ];
    const [change] = projectionChanges(timelineChecks, [first], null, [
      { id: "v1", fetchedAt: "2026-12-01T15:00:00.000Z" },
    ]);
    expect(change).toMatchObject({
      kind: "first-seen",
      windowStart: "2026-12-01T14:00:00.000Z",
    });
  });

  it("calls a change undated when either version has no slate, and uses the fetch time without its check", () => {
    const undated = snapshot("d", "2026-12-01T21:00:00.000Z", null, NIGHT_1);
    const [change] = projectionChanges([], [undated], update);
    expect(change).toMatchObject({
      kind: "undated",
      seenAt: "2026-12-01T21:00:00.000Z",
      windowStart: null,
    });
    expect(change?.diff?.changed).toHaveLength(1);
  });
});

describe("checkGaps", () => {
  const start = Date.parse("2026-12-01T05:00:00.000Z");
  const end = Date.parse("2026-12-01T07:00:00.000Z");

  it("lists failed checks and stretches over the limit, from the last check before the range to its end", () => {
    const checks = [
      check("2026-12-01T04:50:00.000Z", "unchanged"),
      check("2026-12-01T05:20:00.000Z", "unchanged"),
      check("2026-12-01T05:50:00.000Z", "link_rejected"),
      check("2026-12-01T06:00:00.000Z", "unchanged"),
    ];
    expect(checkGaps(checks, { start, end }, 40 * MINUTE)).toEqual([
      { kind: "failed", at: "2026-12-01T05:50:00.000Z", outcome: "link_rejected" },
      {
        kind: "missing",
        from: "2026-12-01T06:00:00.000Z",
        to: "2026-12-01T07:00:00.000Z",
        minutes: 60,
      },
    ]);
  });

  it("counts a range with no checks at all as one missing stretch", () => {
    expect(checkGaps([], { start, end }, 40 * MINUTE)).toEqual([
      {
        kind: "missing",
        from: "2026-12-01T05:00:00.000Z",
        to: "2026-12-01T07:00:00.000Z",
        minutes: 120,
      },
    ]);
  });

  it("ignores checks after the range", () => {
    const checks = [
      check("2026-12-01T05:30:00.000Z", "unchanged"),
      check("2026-12-01T06:10:00.000Z", "unchanged"),
      check("2026-12-01T06:45:00.000Z", "unchanged"),
      check("2026-12-01T08:00:00.000Z", "unavailable"),
    ];
    expect(checkGaps(checks, { start, end }, 40 * MINUTE)).toEqual([]);
  });
});

describe("tipOffTimings", () => {
  const changes = projectionChanges(
    [],
    [
      snapshot("b", "2026-12-01T22:00:00.000Z", "2026-12-01", NIGHT_1_UPDATED),
      snapshot("c", "2026-12-02T00:40:00.000Z", "2026-12-01", [
        row("1", "BOS", 22),
        row("2", "NYK", 15),
        row("3", "LAL", 27),
      ]),
      snapshot("d", "2026-12-02T01:00:00.000Z", "2026-12-01", [
        row("1", "BOS", 24),
        row("2", "NYK", 15),
        row("3", "LAL", 27),
      ]),
    ],
    snapshot("a", "2026-12-01T15:00:00.000Z", "2026-12-01", NIGHT_1)
  );
  const games = [
    { date: "2026-12-01", home: "NYK", away: "BOS", tipOff: "2026-12-02T00:30:00.000Z" },
    { date: "2026-12-01", home: "LAL", away: "DEN", tipOff: "2026-12-02T03:30:00.000Z" },
    { date: "2026-12-01", home: "MIA", away: "ORL", tipOff: "2026-12-02T00:00:00.000Z" },
    { date: "2026-12-02", home: "BOS", away: "PHI", tipOff: "2026-12-03T00:00:00.000Z" },
  ];

  it("gives each game the last change for its teams before tip-off, and counts those after", () => {
    expect(tipOffTimings(changes, games)).toEqual([
      {
        ...games[0],
        lastChange: { seenAt: "2026-12-01T22:00:00.000Z", windowStart: null },
        minutesBeforeTipOff: 150,
        changesAfterTipOff: 1,
      },
      {
        ...games[1],
        lastChange: { seenAt: "2026-12-02T00:40:00.000Z", windowStart: null },
        minutesBeforeTipOff: 170,
        changesAfterTipOff: 0,
      },
      { ...games[2], lastChange: null, minutesBeforeTipOff: null, changesAfterTipOff: 0 },
      // Another night's game: changes to tonight's slate don't count for it.
      { ...games[3], lastChange: null, minutesBeforeTipOff: null, changesAfterTipOff: 0 },
    ]);
  });
});

describe("easternDayOf", () => {
  it("credits a check after midnight UTC to the US Eastern evening it ran in", () => {
    expect(easternDayOf("2026-12-02T03:00:00.000Z")).toBe("2026-12-01");
    expect(easternDayOf("2026-12-02T05:00:00.000Z")).toBe("2026-12-02");
  });
});
