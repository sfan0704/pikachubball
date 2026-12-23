import { describe, expect, it } from "vitest";
import {
  perGameValues,
  weeklyAllPlay,
  weeklyPerGameAllPlay,
  type PerGameCategory,
  type TeamGamesValues,
  type TeamRecord,
} from "../../../shared/domain";

const COUNTING = { kind: "counting" } as const;
const PTS: PerGameCategory = { statId: "12", direction: "higher", makeup: COUNTING };
const REB: PerGameCategory = { statId: "15", direction: "higher", makeup: COUNTING };
const TO: PerGameCategory = { statId: "19", direction: "lower", makeup: COUNTING };
const FG: PerGameCategory = {
  statId: "5",
  direction: "higher",
  makeup: { kind: "ratio", topStatId: "4", bottomStatId: "3" },
};
const CATEGORIES = [PTS, REB, FG];

const record = (wins: number, losses: number, ties: number): TeamRecord => ({
  wins,
  losses,
  ties,
});

function team(
  teamKey: string,
  games: number | null,
  values: Record<string, number | null>
): TeamGamesValues {
  return {
    teamKey,
    values,
    games: games === null ? null : { completed: games, live: 0, remaining: 0 },
  };
}

/** The ticket's worked example: A plays the most games, B the fewest. */
const example = (): TeamGamesValues[] => [
  team("A", 40, { [PTS.statId]: 1000, [REB.statId]: 400, [FG.statId]: 0.47 }),
  team("B", 30, { [PTS.statId]: 840, [REB.statId]: 330, [FG.statId]: 0.48 }),
  team("C", 35, { [PTS.statId]: 910, [REB.statId]: 315, [FG.statId]: 0.46 }),
  team("D", 35, { [PTS.statId]: 875, [REB.statId]: 385, [FG.statId]: 0.475 }),
];

describe("perGameValues", () => {
  it("divides counting categories by games played and keeps ratios", () => {
    const [a] = example();
    expect(perGameValues(CATEGORIES, a).values).toEqual({
      [PTS.statId]: 25,
      [REB.statId]: 10,
      [FG.statId]: 0.47,
    });
  });

  it("counts live games as played", () => {
    const live: TeamGamesValues = {
      teamKey: "A",
      values: { [PTS.statId]: 100 },
      games: { completed: 3, live: 1, remaining: 6 },
    };
    expect(perGameValues([PTS], live).values[PTS.statId]).toBe(25);
  });

  it("makes counting values unknown, not zero, with 0 or unknown games", () => {
    const values = { [PTS.statId]: 0, [FG.statId]: 0.5 };
    expect(perGameValues(CATEGORIES, team("A", 0, values)).values).toEqual({
      [PTS.statId]: null,
      [REB.statId]: null,
      [FG.statId]: 0.5,
    });
    expect(perGameValues(CATEGORIES, team("A", null, values)).values[PTS.statId]).toBeNull();
  });

  it("keeps an unknown counting value unknown", () => {
    expect(perGameValues([PTS], team("A", 10, { [PTS.statId]: null })).values[PTS.statId]).toBe(
      null
    );
  });
});

describe("weeklyPerGameAllPlay", () => {
  it("matches the ticket's worked example", () => {
    expect(weeklyAllPlay(CATEGORIES, example()).A.total).toEqual(record(7, 2, 0));
    const perGame = weeklyPerGameAllPlay(CATEGORIES, example());
    expect(perGame.A.total).toEqual(record(2, 6, 1));
    expect(perGame.B.total).toEqual(record(8, 0, 1));
  });

  it("ranks turnovers per game lower-wins", () => {
    const perGame = weeklyPerGameAllPlay(
      [TO],
      [team("A", 40, { [TO.statId]: 60 }), team("B", 20, { [TO.statId]: 40 })]
    );
    expect(perGame.A.total).toEqual(record(1, 0, 0));
    expect(perGame.B.total).toEqual(record(0, 1, 0));
  });

  it("gives a team with 0 games no counting results, but still its ratio results", () => {
    const teams = [
      team("A", 0, { [PTS.statId]: 0, [REB.statId]: 0, [FG.statId]: 0.5 }),
      ...example().slice(1),
    ];
    const perGame = weeklyPerGameAllPlay(CATEGORIES, teams);
    expect(perGame.A.total).toEqual(record(3, 0, 0));
    expect(perGame.A.byCategory[PTS.statId]).toEqual(record(0, 0, 0));
    expect(perGame.B.byCategory[PTS.statId]).toEqual(record(2, 0, 0));
  });
});
