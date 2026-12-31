import { describe, expect, it } from "vitest";
import { rankDrops, type DropCandidate } from "../../../shared/domain";

const player = (playerKey: string, more: Partial<DropCandidate> = {}): DropCandidate => ({
  playerKey,
  seasonScore: 0,
  last14Score: 0,
  last14Games: 6,
  ...more,
});

describe("rankDrops", () => {
  it("lists the weakest first by the mean of the season and last-14 scores", () => {
    const { ranked, unranked } = rankDrops([
      player("a", { seasonScore: 0.5, last14Score: 0.1 }),
      player("b", { seasonScore: -0.6, last14Score: -0.2 }),
      player("c", { seasonScore: -0.1, last14Score: -0.9 }),
    ]);
    expect(ranked.map(({ playerKey, rank }) => [playerKey, rank])).toEqual([
      ["c", 1],
      ["b", 2],
      ["a", 3],
    ]);
    expect(ranked[0]).toMatchObject({ strength: -0.5, basis: "season-and-last14" });
    expect(unranked).toEqual([]);
  });

  it("uses the season alone with fewer than 4 games in the last 14 days", () => {
    const { ranked } = rankDrops([
      player("three", { seasonScore: -0.2, last14Score: -3, last14Games: 3 }),
      player("none", { seasonScore: -0.3, last14Score: null, last14Games: 0 }),
      player("four", { seasonScore: -0.2, last14Score: -3, last14Games: 4 }),
    ]);
    expect(ranked).toEqual([
      { playerKey: "four", rank: 1, strength: -1.6, basis: "season-and-last14" },
      { playerKey: "none", rank: 2, strength: -0.3, basis: "season" },
      { playerKey: "three", rank: 3, strength: -0.2, basis: "season" },
    ]);
  });

  it("gives tied players one rank, listed by key whatever order they come in", () => {
    const players = [player("c"), player("a"), player("b", { seasonScore: 1 })];
    const order = rankDrops(players);
    expect(order.ranked.map(({ playerKey, rank }) => [playerKey, rank])).toEqual([
      ["a", 1],
      ["c", 1],
      ["b", 3],
    ]);
    expect(rankDrops([...players].reverse())).toEqual(order);
  });

  it("names a player with a missing score instead of placing them", () => {
    expect(
      rankDrops([
        player("noSeason", { seasonScore: null }),
        player("noLog", { last14Games: null, last14Score: null }),
        player("noRecent", { last14Score: null }),
      ])
    ).toEqual({
      ranked: [],
      unranked: [
        { playerKey: "noLog", reason: "last14-unknown" },
        { playerKey: "noRecent", reason: "last14-unknown" },
        { playerKey: "noSeason", reason: "season-score-unknown" },
      ],
    });
  });
});
