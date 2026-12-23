import { describe, expect, it } from "vitest";
import {
  countedSeason,
  countedWeek,
  median,
  weekSkips,
  type LeagueWeek,
  type MatchupPairing,
  type PerGameCategory,
  type TeamRecord,
  type TeamWeekValues,
} from "../../../shared/domain";

const COUNTING = { kind: "counting" } as const;
const PTS: PerGameCategory = { statId: "12", direction: "higher", makeup: COUNTING };
const TO: PerGameCategory = { statId: "19", direction: "lower", makeup: COUNTING };
const CATEGORIES = [PTS, TO];

const record = (wins: number, losses: number, ties: number): TeamRecord => ({
  wins,
  losses,
  ties,
});

/** A team that played `completed` games, scoring `points` with `turnovers`. */
function team(
  teamKey: string,
  completed: number | null,
  points: number,
  turnovers: number
): TeamWeekValues {
  return {
    teamKey,
    values: { [PTS.statId]: points, [TO.statId]: turnovers },
    games: completed === null ? null : { completed, live: 0, remaining: 0 },
  };
}

function pairing(a: string, b: string): MatchupPairing {
  return { teamKeys: [a, b], winnerTeamKey: null, isTied: false };
}

function week(number: number, teams: TeamWeekValues[], inProgress = false): LeagueWeek {
  return {
    week: number,
    inProgress,
    categories: CATEGORIES,
    teams,
    pairings: [pairing("a", "b"), pairing("c", "d")],
  };
}

/** Four teams that all played a normal week: a is strongest, d weakest. */
const normalTeams = (): TeamWeekValues[] => [
  team("a", 36, 400, 10),
  team("b", 34, 300, 20),
  team("c", 35, 200, 30),
  team("d", 33, 100, 40),
];

/** Team a sat most players: few points, but the fewest turnovers. */
const sittingTeams = (): TeamWeekValues[] => [
  team("a", 12, 90, 5),
  team("b", 34, 300, 20),
  team("c", 35, 200, 30),
  team("d", 33, 100, 40),
];

describe("median", () => {
  it("takes the middle value, or the mean of the two middle ones", () => {
    expect(median([])).toBeNull();
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 30, 20])).toBe(25);
  });
});

describe("weekSkips", () => {
  it("skips nobody in a normal week", () => {
    expect(weekSkips(week(3, normalTeams()))).toEqual({});
  });

  it("skips a team under 70% of the median, with the numbers that decided it", () => {
    expect(weekSkips(week(3, sittingTeams()))).toEqual({
      a: { week: 3, played: 12, median: 33.5 },
    });
  });

  it("keeps a team at exactly the cut-off", () => {
    const teams = [team("a", 28, 0, 0), team("b", 40, 0, 0), team("c", 40, 0, 0)];
    expect(weekSkips(week(3, teams))).toEqual({});
  });

  it("skips both sides of a matchup that sat players, and keeps an ordinary short week", () => {
    const played = { a: 17, b: 29, c: 37, d: 44, e: 44, f: 45, g: 46 };
    const teams = Object.entries(played).map(([key, games]) => team(key, games, 0, 0));
    expect(Object.keys(weekSkips(week(8, teams)))).toEqual(["a", "b"]);
  });

  it("uses another share when given one", () => {
    expect(Object.keys(weekSkips(week(3, normalTeams()), 0.96))).toEqual(["d"]);
  });

  it("skips a team whose games are unknown, and leaves it out of the median", () => {
    const teams = [team("a", null, 0, 0), team("b", 30, 0, 0), team("c", 40, 0, 0)];
    expect(weekSkips(week(3, teams))).toEqual({ a: { week: 3, played: null, median: 35 } });
  });

  it("holds nobody to the cut-off while the week is in progress", () => {
    const teams = [team("a", 4, 0, 0), team("b", 11, 0, 0), team("c", 8, 0, 0)];
    expect(weekSkips(week(3, teams, true))).toEqual({});
    expect(Object.keys(weekSkips(week(3, teams)))).toEqual(["a"]);
  });

  it("skips only unknown games before any game is played", () => {
    const teams = [team("a", 0, 0, 0), team("b", 0, 0, 0), team("c", null, 0, 0)];
    expect(weekSkips(week(3, teams, true))).toEqual({ c: { week: 3, played: null, median: 0 } });
  });
});

describe("countedWeek", () => {
  it("leaves a normal week as plain all-play and official records", () => {
    const period = countedWeek(week(3, normalTeams()));

    expect(period.allPlay.a.total).toEqual(record(6, 0, 0));
    expect(period.allPlay.d.total).toEqual(record(0, 6, 0));
    expect(period.perGameAllPlay.a.total).toEqual(record(6, 0, 0));
    expect(period.countedRecords).toEqual({
      a: record(2, 0, 0),
      b: record(0, 2, 0),
      c: record(2, 0, 0),
      d: record(0, 2, 0),
    });
    expect(period.skippedWeeks).toEqual({});
    expect(period.weeks).toBe(1);
  });

  it("takes a skipped team out of its own and everyone else's all-play and luck", () => {
    const period = countedWeek(week(3, sittingTeams()));

    expect(period.allPlay.a).toBeUndefined();
    expect(period.allPlay.b.total).toEqual(record(4, 0, 0));
    expect(period.allPlay.d.total).toEqual(record(0, 4, 0));
    expect(period.perGameAllPlay.a).toBeUndefined();
    expect(period.perGameAllPlay.b.total).toEqual(record(4, 0, 0));
    expect(period.countedRecords.a).toBeUndefined();
    // The opponent that counted keeps its own official result.
    expect(period.countedRecords.b).toEqual(record(1, 1, 0));
    expect(period.skippedWeeks).toEqual({ a: [{ week: 3, played: 12, median: 33.5 }] });
  });

  it("drops both teams of a pairing when both sat", () => {
    const teams = [
      team("a", 10, 90, 5),
      team("b", 11, 80, 6),
      team("c", 35, 200, 30),
      team("d", 33, 100, 40),
      team("e", 34, 150, 35),
    ];
    const period = countedWeek(week(3, teams));

    expect(Object.keys(period.allPlay).sort()).toEqual(["c", "d", "e"]);
    expect(Object.keys(period.countedRecords).sort()).toEqual(["c", "d"]);
    expect(Object.keys(period.skippedWeeks).sort()).toEqual(["a", "b"]);
  });
});

describe("countedWeek per game", () => {
  it("ranks counting stats per game, so a team with fewer games can rank higher", () => {
    // b scored less in total but more per game than a.
    const teams = [
      team("a", 40, 400, 40),
      team("b", 30, 330, 24),
      team("c", 35, 200, 30),
      team("d", 33, 100, 40),
    ];
    const period = countedWeek(week(3, teams));

    expect(period.allPlay.a.total).toEqual(record(3, 2, 1));
    expect(period.perGameAllPlay.a.total).toEqual(record(3, 3, 0));
    expect(period.perGameAllPlay.b.total).toEqual(record(6, 0, 0));
  });
});

describe("countedSeason", () => {
  const seasonRecords = { a: record(10, 4, 2), b: record(6, 9, 1), c: record(8, 8, 0) };

  it("adds up only the weeks each team counted", () => {
    const period = countedSeason([week(2, sittingTeams()), week(1, normalTeams())], seasonRecords);

    // Week 1 only for a; both weeks for b.
    expect(period.allPlay.a.total).toEqual(record(6, 0, 0));
    expect(period.allPlay.b.total).toEqual(record(8, 2, 0));
    expect(period.perGameAllPlay.a.total).toEqual(record(6, 0, 0));
    expect(period.perGameAllPlay.b.total).toEqual(record(8, 2, 0));
    expect(period.skippedWeeks).toEqual({ a: [{ week: 2, played: 12, median: 33.5 }] });
    expect(period.weeks).toBe(2);
  });

  it("takes a finished skipped week's official result off the season record", () => {
    const period = countedSeason([week(1, normalTeams()), week(2, sittingTeams())], seasonRecords);

    // a went 1–1 against b in week 2: TO won, PTS lost.
    expect(period.countedRecords.a).toEqual(record(9, 3, 2));
    expect(period.countedRecords.b).toEqual(seasonRecords.b);
    expect(period.countedRecords.c).toEqual(seasonRecords.c);
  });

  it("counts a low-games week still in progress", () => {
    const weeks = [week(1, normalTeams()), week(2, sittingTeams(), true)];
    const period = countedSeason(weeks, seasonRecords);

    expect(period.skippedWeeks).toEqual({});
    expect(period.countedRecords.a).toEqual(seasonRecords.a);
  });

  it("leaves the season record alone for a week in progress skipped for unknown games", () => {
    const [, ...others] = normalTeams();
    const unknown = [team("a", null, 90, 5), ...others];
    const period = countedSeason([week(1, normalTeams()), week(2, unknown, true)], seasonRecords);

    expect(period.countedRecords.a).toEqual(seasonRecords.a);
    expect(period.skippedWeeks.a).toHaveLength(1);
    expect(period.allPlay.a.total).toEqual(record(6, 0, 0));
  });

  it("lists several skipped weeks in week order", () => {
    const period = countedSeason(
      [week(5, sittingTeams()), week(1, normalTeams()), week(2, sittingTeams())],
      seasonRecords
    );

    expect(period.skippedWeeks.a.map((skipped) => skipped.week)).toEqual([2, 5]);
    expect(period.countedRecords.a).toEqual(record(8, 2, 2));
  });

  it("claims no counted record when Yahoo's record can't hold the skipped weeks", () => {
    const period = countedSeason([week(1, normalTeams()), week(2, sittingTeams())], {
      a: record(0, 0, 3),
    });

    expect(period.countedRecords).toEqual({});
  });
});
