import { describe, expect, it } from "vitest";
import type { SnapshotPlayer, TeamSnapshot } from "../../../shared/domain";
import {
  expectedGames,
  projectedFinal,
  teamAhead,
  unplayedShare,
  type LineupDays,
} from "../../../shared/domain/week-projection";
import { STANDARD_CATEGORIES, STAT } from "../../support/builders";
import {
  AVERAGES,
  clock,
  DAYS,
  POOL,
  seasonOf,
  snapshotPlayer,
  totalsOf,
  TWO_SLOTS,
} from "../../support/week-forecast";

const WEEK: LineupDays = { dates: DAYS, rosterSlots: TWO_SLOTS };
const SEASON = seasonOf(AVERAGES.guard, 30);

/** The expected number of games of each entry, or why there are none. */
function ahead(players: readonly SnapshotPlayer[], week = WEEK) {
  const result = teamAhead(week, { counted: {}, players }, POOL);
  return result.kind === "known" ? result.games.map(({ expected }) => expected) : result.reason;
}

/** A team's projected points. */
function points(team: TeamSnapshot): number | null {
  const result = teamAhead(WEEK, team, POOL);
  return result.kind === "known"
    ? projectedFinal(team.counted, result.games, STANDARD_CATEGORIES)[STAT.pts]
    : null;
}

describe("expectedGames", () => {
  it.each([
    [1, 0.91],
    [2, 0.89],
    [3, 0.88],
    [4, 0.87],
    [6, 0.87],
  ])("counts %d games left at the measured rate", (games, rate) => {
    expect(expectedGames(SEASON, games).expected / games).toBeCloseTo(rate, 2);
  });

  it("spreads the number played by the measured variance, scaled up past four games", () => {
    expect(expectedGames(SEASON, 1).variance).toBeCloseTo(0.0811, 4);
    expect(expectedGames(SEASON, 6).variance).toBeCloseTo(1.9144, 4);
    expect(expectedGames(SEASON, 0)).toMatchObject({ expected: 0, variance: 0 });
  });
});

describe("unplayedShare", () => {
  it.each([
    ["the first tip", clock(1, "12:00"), 1],
    ["midway through the third", clock(3, "6:00"), 0.375],
    ["overtime on a clock", clock(5, "3:00"), 0],
    ["halftime", { kind: "text", text: "Halftime" } as const, 0.5],
    ["overtime in words", { kind: "text", text: "OT 2:10" } as const, 0],
    ["the end of a quarter", { kind: "text", text: "End of 3rd" } as const, 0.25],
    ["the end of a quarter, shorter", { kind: "text", text: "End Q1" } as const, 0.75],
    ["a text that doesn't say", { kind: "text", text: "Delayed" } as const, null],
  ])("at %s", (_, progress, share) => {
    expect(unplayedShare(progress)).toBe(share);
  });
});

describe("teamAhead", () => {
  it("adds each player's average over the games they should play", () => {
    const team = {
      counted: totalsOf({ pts: 100 }),
      players: [snapshotPlayer({ dates: DAYS.slice(1, 3) })],
    };
    expect(points(team)).toBeCloseTo(100 + 18 * 2 * 0.893563358, 9);
  });

  it("counts a player who is out as nothing, and again once the tag is lifted", () => {
    const star = snapshotPlayer({ dates: DAYS, designation: "O" });
    expect(ahead([star])).toEqual([]);
    expect(ahead([{ ...star, designation: null }])).toHaveLength(1);
    expect(ahead([{ ...star, designation: "GTD" }])).toHaveLength(1);
  });

  it("fills a slot an injured starter leaves with a healthy bench player", () => {
    const starters = ["a", "b"].map((playerKey) => snapshotPlayer({ playerKey, dates: [DAYS[1]] }));
    const bench = snapshotPlayer({
      playerKey: "c",
      season: seasonOf({ pts: 5 }, 30),
      dates: [DAYS[1]],
    });
    expect(ahead([...starters, bench])).toHaveLength(2);
    const counted = totalsOf({});
    const injured = [starters[0], { ...starters[1], designation: "INJ" }, bench];
    expect(points({ counted, players: injured })).toBeCloseTo((18 + 5) * 0.910947633, 9);
  });

  it("keeps the slot of a started player taken today, whether the game is over or not", () => {
    const done = snapshotPlayer({ playerKey: "x", startedToday: { slot: "Util", live: null } });
    const others = ["a", "b"].map((playerKey) => snapshotPlayer({ playerKey, dates: [DAYS[0]] }));
    expect(ahead([done, ...others])).toHaveLength(1);
  });

  it("counts a live game's unplayed share in full, beside the games after it", () => {
    const live = snapshotPlayer({
      dates: [DAYS[2]],
      startedToday: { slot: "Util", live: clock(3, "6:00") },
    });
    expect(ahead([live])).toEqual([0.910947633, 0.375]);
    expect(ahead([{ ...live, designation: "O" }])).toEqual([]);
  });

  it("names a player with games left who hasn't played this season, and leaves the slot to others", () => {
    const rookie = snapshotPlayer({ playerKey: "r", season: seasonOf({}, 0), dates: [DAYS[1]] });
    const idle = { ...rookie, playerKey: "s", dates: [] };
    const result = teamAhead(WEEK, { counted: {}, players: [rookie, idle] }, POOL);
    expect(result).toEqual({ kind: "known", games: [], withoutAverage: ["r"], gamesLeft: 0 });
  });

  it("gives the same games in the same order however the players arrive", () => {
    const players = ["a", "b", "c"].map((playerKey, index) =>
      snapshotPlayer({ playerKey, season: seasonOf({ pts: 10 + index }, 30), dates: DAYS })
    );
    const team = (own: readonly SnapshotPlayer[]) => ({ counted: {}, players: own });
    expect(teamAhead(WEEK, team([...players].reverse()), POOL)).toEqual(
      teamAhead(WEEK, team(players), POOL)
    );
  });

  it.each([
    ["schedule-not-read", { dates: null }],
    ["average-not-read", { dates: DAYS, season: null }],
    [
      "live-game-unreadable",
      { startedToday: { slot: "Util", live: { kind: "text", text: "Delayed" } as const } },
    ],
  ])("says %s instead of guessing, unless the player is out", (reason, unread) => {
    expect(ahead([snapshotPlayer(unread)])).toBe(reason);
    expect(ahead([snapshotPlayer({ ...unread, designation: "O" })])).toEqual([]);
  });

  it("can't tell with a starting slot the app doesn't know", () => {
    const rosterSlots = [{ ...TWO_SLOTS[0], fits: null }];
    expect(ahead([snapshotPlayer()], { ...WEEK, rosterSlots })).toBe("lineup-unknown");
  });
});
