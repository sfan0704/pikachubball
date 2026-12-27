import { describe, expect, it } from "vitest";
import type { DailyProjection } from "../../../../../server/fantasy/basketball-monster/basketball-monster-source";
import { ProjectionIndex } from "../../../../../server/fantasy/basketball-monster/projection-match";

function row(name: string, nbaTeam: string): DailyProjection {
  return {
    bbmId: name,
    name,
    nbaTeam,
    positions: ["G"],
    opponent: "BOS",
    minutes: 30,
    injury: null,
    stats: {},
  };
}

const ROWS = [
  row("Nikola Jokic", "DEN"),
  row("Marcus Morris", "CLE"),
  row("Marcus Morris", "NYK"),
  row("Kevin Porter", "MIL"),
  row("Michael Porter", "BKN"),
  row("Cam Johnson", "DEN"),
];

describe("ProjectionIndex", () => {
  const index = new ProjectionIndex(ROWS, { "6014": "Cam Johnson" });

  it("matches the same name on the same team, accents aside", () => {
    expect(
      index.match({ playerKey: "466.p.1", name: "Nikola Jokić", nbaTeam: "DEN" })
    ).toMatchObject({
      status: "matched",
      projection: { name: "Nikola Jokic" },
    });
  });

  it("picks the same team when two teams have the name", () => {
    expect(
      index.match({ playerKey: "466.p.2", name: "Marcus Morris Sr.", nbaTeam: "NYK" })
    ).toMatchObject({
      status: "matched",
      projection: { nbaTeam: "NYK" },
    });
  });

  it("matches a unique name on another team, as after a trade", () => {
    expect(index.match({ playerKey: "466.p.3", name: "Nikola Jokic", nbaTeam: "LAL" }).status).toBe(
      "matched"
    );
  });

  it("uses an override by Yahoo player id", () => {
    expect(
      index.match({ playerKey: "466.p.6014", name: "Cameron Johnson", nbaTeam: "DEN" })
    ).toMatchObject({
      status: "override",
      projection: { name: "Cam Johnson" },
    });
  });

  it("offers same-name rows when the team doesn't settle it", () => {
    const match = index.match({ playerKey: "466.p.4", name: "Marcus Morris", nbaTeam: "PHI" });
    expect(match).toMatchObject({
      status: "unmatched",
      candidates: [{ nbaTeam: "CLE" }, { nbaTeam: "NYK" }],
    });
  });

  it("offers family-name rows, the player's team first, at most 3", () => {
    const many = new ProjectionIndex(
      [
        row("A Porter", "MIL"),
        row("B Porter", "MIL"),
        row("C Porter", "MIL"),
        row("D Porter", "BKN"),
      ],
      {}
    );
    expect(many.match({ playerKey: "466.p.7", name: "Otto Porter", nbaTeam: "BKN" })).toMatchObject(
      {
        status: "unmatched",
        candidates: [{ name: "D Porter" }, { name: "A Porter" }, { name: "B Porter" }],
      }
    );
    expect(index.match({ playerKey: "466.p.6", name: "Otto Porter", nbaTeam: "BKN" })).toEqual({
      status: "unmatched",
      candidates: [ROWS[4], ROWS[3]],
    });
  });

  it("says which NBA teams the file covers", () => {
    expect(index.hasTeam("DEN")).toBe(true);
    expect(index.hasTeam("PHO")).toBe(false);
  });
});
