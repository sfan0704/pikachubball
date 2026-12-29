import { describe, expect, it } from "vitest";
import {
  biggestMovers,
  diffProjections,
  teamsTouched,
  type ProjectionRow,
} from "../../../shared/domain";

function row(overrides: Partial<ProjectionRow> & Pick<ProjectionRow, "bbmId">): ProjectionRow {
  return {
    name: `Player ${overrides.bbmId}`,
    nbaTeam: "BOS",
    opponent: "@NYK",
    injury: null,
    stats: { "2": 30, "12": 20 },
    ...overrides,
  };
}

describe("diffProjections", () => {
  it("finds nothing between identical versions", () => {
    const rows = [row({ bbmId: "1" }), row({ bbmId: "2" })];
    expect(diffProjections(rows, rows)).toEqual({ added: [], removed: [], changed: [] });
  });

  it("matches players by Basketball Monster id, not by name or team", () => {
    const before = [row({ bbmId: "7", name: "J. Doe", nbaTeam: "BOS" })];
    const after = [row({ bbmId: "7", name: "John Doe", nbaTeam: "MIA" })];
    expect(diffProjections(before, after)).toEqual({ added: [], removed: [], changed: [] });
  });

  it("lists only the stats that moved, before and after", () => {
    const before = [row({ bbmId: "1", stats: { "2": 30, "12": 20, "15": 5 } })];
    const after = [row({ bbmId: "1", stats: { "2": 34, "12": 20, "15": 6.5 } })];
    expect(diffProjections(before, after).changed).toEqual([
      {
        bbmId: "1",
        name: "Player 1",
        nbaTeam: "BOS",
        stats: { "2": { from: 30, to: 34 }, "15": { from: 5, to: 6.5 } },
      },
    ]);
  });

  it("reports a stat that appears or disappears as a move from or to null, never 0", () => {
    const before = [row({ bbmId: "1", stats: { "2": 30 } })];
    const after = [row({ bbmId: "1", stats: { "12": 18 } })];
    expect(diffProjections(before, after).changed[0]?.stats).toEqual({
      "2": { from: 30, to: null },
      "12": { from: null, to: 18 },
    });
  });

  it("reports an injury status change and an opponent change", () => {
    const before = [row({ bbmId: "1", injury: null })];
    const after = [row({ bbmId: "1", injury: "Questionable", opponent: "NYK" })];
    expect(diffProjections(before, after).changed).toEqual([
      {
        bbmId: "1",
        name: "Player 1",
        nbaTeam: "BOS",
        injury: { from: null, to: "Questionable" },
        opponent: { from: "@NYK", to: "NYK" },
        stats: {},
      },
    ]);
  });

  it("lists players added and removed", () => {
    const before = [row({ bbmId: "1" }), row({ bbmId: "2", nbaTeam: "MIA" })];
    const after = [row({ bbmId: "1" }), row({ bbmId: "3", nbaTeam: "LAL" })];
    expect(diffProjections(before, after)).toEqual({
      added: [{ bbmId: "3", name: "Player 3", nbaTeam: "LAL" }],
      removed: [{ bbmId: "2", name: "Player 2", nbaTeam: "MIA" }],
      changed: [],
    });
  });

  it("compares a player listed twice row by row instead of dropping one", () => {
    const before = [row({ bbmId: "1" }), row({ bbmId: "1", stats: { "2": 10 } })];
    const after = [row({ bbmId: "1" }), row({ bbmId: "1", stats: { "2": 12 } })];
    expect(diffProjections(before, after).changed.map((change) => change.stats)).toEqual([
      { "2": { from: 10, to: 12 } },
    ]);
  });
});

describe("biggestMovers", () => {
  it("keeps the largest moves per stat either way, ties by name, stats in id order", () => {
    const before = [
      row({ bbmId: "1", name: "Cole", stats: { "12": 20, "2": 30 } }),
      row({ bbmId: "2", name: "Abel", stats: { "12": 20 } }),
      row({ bbmId: "3", name: "Baker", stats: { "12": 20 } }),
      row({ bbmId: "4", name: "Dunn", stats: { "12": 20 } }),
    ];
    const after = [
      row({ bbmId: "1", name: "Cole", stats: { "12": 26, "2": 28 } }),
      row({ bbmId: "2", name: "Abel", stats: { "12": 17 } }),
      row({ bbmId: "3", name: "Baker", stats: { "12": 23 } }),
      row({ bbmId: "4", name: "Dunn", stats: { "12": 21 } }),
    ];
    const movers = biggestMovers(diffProjections(before, after).changed, 3);
    expect(Object.keys(movers)).toEqual(["2", "12"]);
    expect(movers["12"]?.map((mover) => [mover.name, mover.from, mover.to])).toEqual([
      ["Cole", 20, 26],
      ["Abel", 20, 17],
      ["Baker", 20, 23],
    ]);
  });

  it("leaves out moves to or from an unprojected stat", () => {
    const changed = diffProjections(
      [row({ bbmId: "1", stats: { "2": 30 } })],
      [row({ bbmId: "1", stats: {} })]
    ).changed;
    expect(biggestMovers(changed, 3)).toEqual({});
  });
});

describe("teamsTouched", () => {
  it("names the teams of players added, removed or changed", () => {
    const before = [
      row({ bbmId: "1", nbaTeam: "BOS" }),
      row({ bbmId: "2", nbaTeam: "MIA" }),
      row({ bbmId: "4", nbaTeam: "DEN" }),
    ];
    const after = [
      row({ bbmId: "1", nbaTeam: "BOS", stats: { "2": 1 } }),
      row({ bbmId: "3", nbaTeam: "LAL" }),
      row({ bbmId: "4", nbaTeam: "DEN" }),
    ];
    expect([...teamsTouched(diffProjections(before, after))].sort()).toEqual(["BOS", "LAL", "MIA"]);
  });
});
