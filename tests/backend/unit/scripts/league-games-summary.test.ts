import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWeekTable } from "../../../../server/fantasy/league-tables";
import {
  cutOffCounts,
  lowestShares,
  median,
  teamWeeks,
  weekShares,
  type TeamWeek,
} from "../../../../scripts/league-games/summary";

const FETCHED_AT = "2026-12-22T12:00:00.000Z";

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(`tests/backend/fixtures/yahoo/${name}`, "utf8")) as unknown;
}

function teamWeek(teamKey: string, played: number | null, points: number | null = null): TeamWeek {
  return { week: 3, teamKey, teamName: teamKey, played, points };
}

describe("league games summary", () => {
  it("reads played as completed plus live games from a recorded week", () => {
    const table = parseWeekTable(fixture("league-week-1.json"), FETCHED_AT);
    const weeks = teamWeeks(table);

    expect(weeks).toHaveLength(table.teams.length);
    for (const [index, team] of table.teams.entries()) {
      const games = team.games;
      expect(weeks[index].played).toBe(games ? games.completed + games.live : null);
    }
  });

  it("refuses a season table", () => {
    const season = parseWeekTable(fixture("league-week-1.json"), FETCHED_AT);
    expect(() => teamWeeks({ ...season, scope: { kind: "season" } })).toThrow("week tables");
  });

  it("takes the middle value, or the mean of the two middle ones", () => {
    expect(median([])).toBeNull();
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 30, 20])).toBe(25);
  });

  it("shares each team's games and points of the week's median, leaving unknown games out", () => {
    const shares = weekShares([
      teamWeek("a", 40, 400),
      teamWeek("b", 10, 100),
      teamWeek("c", 36, 300),
      teamWeek("d", null),
    ]);

    expect(shares.map((team) => team.medianPlayed)).toEqual([36, 36, 36, 36]);
    expect(shares[1].share).toBeCloseTo(10 / 36);
    expect(shares[1].pointsShare).toBeCloseTo(1 / 3);
    expect(shares[3].share).toBeNull();
    expect(shares[3].pointsShare).toBeNull();
  });

  it("gives no share when the week's median is zero", () => {
    expect(weekShares([teamWeek("a", 0), teamWeek("b", 0)]).map((team) => team.share)).toEqual([
      null,
      null,
    ]);
  });

  it("counts team-weeks under each cut-off out of those that can be judged", () => {
    const shares = weekShares([
      teamWeek("a", 40),
      teamWeek("b", 10),
      teamWeek("c", 36),
      teamWeek("d", 20),
      teamWeek("e", null),
    ]);

    expect(cutOffCounts(shares, [0.4, 0.8])).toEqual([
      { fraction: 0.4, skipped: 1, judged: 4 },
      { fraction: 0.8, skipped: 2, judged: 4 },
    ]);
  });

  it("lists the lowest shares first and unknown ones last", () => {
    const shares = weekShares([teamWeek("a", null), teamWeek("b", 40), teamWeek("c", 10)]);

    expect(lowestShares(shares, 3).map((team) => team.teamKey)).toEqual(["c", "b", "a"]);
    expect(lowestShares(shares, 1)).toHaveLength(1);
  });
});
