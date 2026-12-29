import { describe, expect, it } from "vitest";
import type { PlayerChange, ProjectionChange } from "../../../../shared/domain";
import {
  changeLine,
  mostChangedPlayers,
  tidy,
} from "../../../../server/mcp/tools/projection-change-summary";

function player(bbmId: string, stats: PlayerChange["stats"], injury = false): PlayerChange {
  return {
    bbmId,
    name: `Player ${bbmId}`,
    nbaTeam: "BOS",
    stats,
    ...(injury ? { injury: { from: null, to: "Q" } } : {}),
  };
}

function update(changed: PlayerChange[], over: Partial<ProjectionChange> = {}): ProjectionChange {
  return {
    kind: "update",
    // 22:00 Eastern on Nov 30, then 01:00 Eastern on Dec 1.
    windowStart: "2026-12-01T03:00:00Z",
    seenAt: "2026-12-01T06:00:00Z",
    slate: "2026-12-01",
    previousSlate: "2026-12-01",
    diff: { added: [], removed: [], changed },
    rows: 2,
    teams: new Set(["BOS"]),
    ...over,
  };
}

describe("tidy", () => {
  it("drops float noise from sums, keeping three decimals", () => {
    expect(tidy(11.100000000000001)).toBe(11.1);
    expect(tidy(0.0345)).toBe(0.035);
  });
});

describe("changeLine", () => {
  it("names the window's start date when it is on an earlier day, the news and the biggest points move", () => {
    const line = changeLine(
      update([
        player("1", { "12": { from: 20, to: 21 } }, true),
        player("2", { "12": { from: 11.100000000000001, to: 14 }, "2": { from: 20, to: 30 } }),
      ])
    );
    expect(line).toBe(
      "2026-11-30 22:00–01:00 (180 min): news update, 2 players changed " +
        "(1 minutes change, 1 injury change); biggest Player 2 (BOS) PTS 11.1 → 14"
    );
  });

  it("falls back to minutes, skips a stat missing on one side, and counts adds and removes", () => {
    const line = changeLine(
      update([], {
        diff: {
          added: [{ bbmId: "3", name: "Player 3", nbaTeam: "NYK" }],
          removed: [{ bbmId: "4", name: "Player 4", nbaTeam: "NYK" }],
          changed: [player("1", { "12": { from: null, to: 10 }, "2": { from: 30, to: 0 } })],
        },
      })
    );
    expect(line).toBe(
      "2026-11-30 22:00–01:00 (180 min): news update, 1 player changed " +
        "(1 minutes change, 1 added, 1 removed); biggest Player 1 (BOS) MIN 30 → 0"
    );
  });

  it("names the teams of a shift, where only other stats moved", () => {
    const nyk = { ...player("2", { "12": { from: 10, to: 10.2 } }), nbaTeam: "NYK" };
    expect(changeLine(update([nyk, player("1", { "12": { from: 20, to: 20.5 } })]))).toBe(
      "2026-11-30 22:00–01:00 (180 min): shift update, BOS, NYK: 2 players changed; " +
        "biggest Player 1 (BOS) PTS 20 → 20.5"
    );
  });

  it("says when nothing read changed, and when only an opponent did", () => {
    expect(changeLine(update([]))).toBe(
      "2026-11-30 22:00–01:00 (180 min): update with no change in the columns read"
    );
    const moved = { ...player("1", {}), opponent: { from: "@NYK", to: "NYK" } };
    expect(changeLine(update([moved]))).toBe(
      "2026-11-30 22:00–01:00 (180 min): news update, 1 player changed (1 opponent change)"
    );
  });

  it("names an undated update's previous slate", () => {
    expect(changeLine(update([player("1", {}, true)], { kind: "undated", slate: null }))).toContain(
      "undated (previous slate 2026-12-01) news update"
    );
  });

  it("describes a first copy with no earlier check, and a new slate", () => {
    expect(
      changeLine(
        update([], { kind: "first-seen", windowStart: null, diff: null, previousSlate: null })
      )
    ).toBe("up to 01:00 (no earlier check): first copy, 2026-12-01 slate, 2 players");
    expect(changeLine(update([], { kind: "first-seen", diff: null, slate: null }))).toContain(
      "first copy, undated slate"
    );
    expect(
      changeLine(update([], { kind: "new-slate", previousSlate: "2026-11-30", slate: null }))
    ).toBe("2026-11-30 22:00–01:00 (180 min): new slate 2026-11-30 → ?, 2 players");
    expect(changeLine(update([], { kind: "new-slate", previousSlate: null }))).toContain(
      "new slate ? → 2026-12-01"
    );
  });
});

describe("mostChangedPlayers", () => {
  it("counts news per player, most first, ties by name; skips shifts and slate switches", () => {
    const one = player("1", { "2": { from: 1, to: 2 } });
    const two = player("2", {}, true);
    const three = player("3", { "2": { from: 1, to: 2 } });
    const shifted = player("4", { "12": { from: 1, to: 2 } });
    expect(
      mostChangedPlayers([
        update([two, one, shifted]),
        update([two, shifted]),
        update([three]),
        update([one, two], { kind: "new-slate" }),
      ])
    ).toEqual([
      "Player 2 (BOS): 2 news updates",
      "Player 1 (BOS): 1 news update",
      "Player 3 (BOS): 1 news update",
    ]);
  });

  it("lists at most five players", () => {
    const players = ["1", "2", "3", "4", "5", "6"].map((id) => player(id, {}, true));
    expect(mostChangedPlayers([update(players)])).toHaveLength(5);
  });
});
