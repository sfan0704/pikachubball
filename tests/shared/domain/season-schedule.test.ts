import { describe, expect, it } from "vitest";
import {
  allSeasonWeeks,
  isSeasonWeek,
  pairingFor,
  weekOutcome,
  weekStatus,
} from "../../../shared/domain";
import { buildTeamTable } from "../../support/builders";

describe("weekStatus", () => {
  const settings = { currentWeek: 5, isFinished: false };

  it("says a week before the current one is finished, the current in progress, a later not started", () => {
    expect(weekStatus(settings, 4)).toBe("finished");
    expect(weekStatus(settings, 5)).toBe("in-progress");
    expect(weekStatus(settings, 6)).toBe("not-started");
  });

  it("says even the last week is finished once the league is", () => {
    expect(weekStatus({ currentWeek: 20, isFinished: true }, 20)).toBe("finished");
  });
});

describe("season weeks", () => {
  it("lists every scoring week from the first to the last", () => {
    expect(allSeasonWeeks({ startWeek: 2, endWeek: 5 })).toEqual([2, 3, 4, 5]);
    expect(allSeasonWeeks({ startWeek: 5, endWeek: 4 })).toEqual([]);
  });

  it("knows which week numbers belong to the season", () => {
    const season = { startWeek: 1, endWeek: 20 };
    expect([0, 1, 20, 21].map((week) => isSeasonWeek(season, week))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });
});

describe("weekOutcome", () => {
  const T = (n: number) => `466.l.1.t.${n}`;
  const pairing = (winnerTeamKey: string | null, isTied = false) => ({
    teamKeys: [T(1), T(2)] as const,
    winnerTeamKey,
    isTied,
  });

  it("gives Yahoo's official win, loss or tie from the team's side, and null while undecided", () => {
    expect(weekOutcome(pairing(T(1)), T(1))).toBe("win");
    expect(weekOutcome(pairing(T(1)), T(2))).toBe("loss");
    expect(weekOutcome(pairing(null, true), T(2))).toBe("tie");
    expect(weekOutcome(pairing(null), T(1))).toBeNull();
  });

  it("finds the team's pairing in the week, and none for a team on a bye", () => {
    const table = buildTeamTable([{}, {}, {}], { pairings: [pairing(null)] });
    expect(pairingFor(table, T(2))?.teamKeys).toEqual([T(1), T(2)]);
    expect(pairingFor(table, T(3))).toBeUndefined();
  });
});
