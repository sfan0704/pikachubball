import { describe, expect, it } from "vitest";
import {
  evaluateTrade,
  lineOf,
  measured,
  type LeagueCategory,
  type PlayerPeriod,
  type StatTotals,
  type Trade,
  type TradeLeague,
  type TradeOutcome,
  type TradePeriod,
  type TradeSide,
} from "../../../shared/domain";
import { CATEGORY, STAT } from "../../support/builders";

const PTS = CATEGORY.pts.statId;
const FG = CATEGORY.fgPct.statId;
const TO = CATEGORY.to.statId;
const CATEGORIES = [CATEGORY.fgPct, CATEGORY.pts, CATEGORY.to];

type PerGame = Partial<Record<"fgm" | "fga" | "pts" | "to", number>>;

/** A player from per-game stats; every stat not given is unknown. */
function player(playerKey: string, perGame: PerGame, gamesPlayed = 10): PlayerPeriod {
  const stats = Object.entries(perGame).map(
    ([name, value]) => [STAT[name as keyof PerGame], measured(value * gamesPlayed)] as const
  );
  return { playerKey, period: { gamesPlayed, line: lineOf(Object.fromEntries(stats)) } };
}

const ROSTERED: readonly PlayerPeriod[] = [
  player("star", { fgm: 10, fga: 20, pts: 30, to: 4 }),
  player("good", { fgm: 6, fga: 12, pts: 20, to: 2 }),
  player("fair", { fgm: 5, fga: 10, pts: 14, to: 2 }),
  player("weak", { fgm: 1, fga: 4, pts: 2, to: 1 }),
];

/** The three best average 12 points, 4 of 8 shots and 1 turnover a game. */
const AVAILABLE: readonly PlayerPeriod[] = [
  player("fa-worst", { fgm: 1, fga: 6, pts: 2, to: 3 }),
  player("fa-3", { fgm: 3, fga: 6, pts: 10, to: 1 }),
  player("fa-1", { fgm: 5, fga: 10, pts: 14, to: 1 }),
  player("fa-2", { fgm: 4, fga: 8, pts: 12, to: 1 }),
];

const totals = (fgm: number, fga: number, pts: number, to: number): StatTotals => ({
  [STAT.fgm]: fgm,
  [STAT.fga]: fga,
  [STAT.pts]: pts,
  [STAT.to]: to,
});

/** Two weeks in, so a weekly change counts twice. */
const LEAGUE: TradeLeague = {
  categories: CATEGORIES,
  daysPlayed: 14,
  teams: [
    { teamKey: "me", totals: totals(400, 1000, 1000, 100) },
    { teamKey: "them", totals: totals(500, 1000, 1100, 120) },
    { teamKey: "r1", totals: totals(450, 1000, 1000, 100) },
    { teamKey: "r2", totals: totals(300, 1000, 900, 90) },
  ],
};

const NO_PUNTS: ReadonlySet<string> = new Set();

function trade(give: readonly string[], get: readonly string[], changes: Partial<Trade> = {}) {
  return {
    mine: { teamKey: "me", punts: NO_PUNTS },
    theirs: { teamKey: "them", punts: NO_PUNTS },
    give,
    get,
    ...changes,
  };
}

const PERIOD: TradePeriod = { rostered: ROSTERED, available: AVAILABLE };

/** The season comparison, with the same stats for both periods. */
function season(proposed: Trade, league: TradeLeague = LEAGUE, period: TradePeriod = PERIOD) {
  return evaluateTrade(proposed, league, { season: period, last14: period }).season;
}

function category(outcome: TradeOutcome, statId: string) {
  const row = outcome.categories.find((candidate) => candidate.statId === statId);
  if (row === undefined) {
    throw new Error(`No category ${statId}`);
  }
  return row;
}

/** Each outcome's weekly change in one stat of a category. */
const weekly = (side: TradeSide, statId: string, part = statId) =>
  side.outcomes.map((outcome) => category(outcome, statId).weeklyChange[part]);

const withCategories = (categories: readonly LeagueCategory[]): TradeLeague => ({
  ...LEAGUE,
  categories,
});

describe("an even trade", () => {
  const result = season(trade(["fair"], ["good"]));

  it("compares the players alone, once, at 3 games a week", () => {
    expect(result.mine.outcomes.map((outcome) => outcome.streamersPerSpot)).toEqual([null]);
    expect(weekly(result.mine, PTS)).toEqual([18]);
    expect(weekly(result.theirs, PTS)).toEqual([-18]);
  });

  it("adds the change for the weeks played and counts rivals before and after, ties as half", () => {
    // Points 1000 to 1036 beats r1, which it tied; the other team falls from 1100 to 1064.
    expect(category(result.mine.outcomes[0], PTS)).toEqual({
      statId: PTS,
      counted: true,
      weeklyChange: { [PTS]: 18 },
      seasonValue: { before: 1000, after: 1036 },
      rivalsBeaten: { before: 1.5, after: 2 },
      unknown: null,
    });
    expect(category(result.theirs.outcomes[0], PTS).seasonValue.after).toBe(1064);
  });

  it("builds a percentage from makes and attempts", () => {
    const row = category(result.mine.outcomes[0], FG);
    expect(row.weeklyChange).toEqual({ [STAT.fgm]: 3, [STAT.fga]: 6 });
    expect(row.seasonValue).toEqual({ before: 0.4, after: 406 / 1012 });
  });

  it("needs no streamer", () => {
    const alone = season(trade(["fair"], ["good"]), LEAGUE, { ...PERIOD, available: [] });
    expect(weekly(alone.mine, PTS)).toEqual([18]);
    expect(alone.mine.streamerScore).toBeNull();
    expect(alone.mine.players.map((row) => row.belowStreamer)).toEqual([null, null]);
  });

  it("treats fewer turnovers as better", () => {
    // 100 to 106 turnovers falls behind r1, which it tied, and still beats the other team.
    const more = season(trade(["good"], ["star"]));
    expect(weekly(more.mine, TO)).toEqual([6]);
    expect(category(more.mine.outcomes[0], TO).rivalsBeaten).toEqual({ before: 1.5, after: 0 });
  });

  it("counts the other team as it would be after the trade", () => {
    // I go from 100 to 112 turnovers and they go from 120 to 108, which now beats me.
    const more = season(trade(["good"], ["star"]));
    expect(category(more.mine.outcomes[0], TO).seasonValue.after).toBe(112);
    expect(category(more.theirs.outcomes[0], TO).seasonValue.after).toBe(108);
    expect(category(more.theirs.outcomes[0], TO).rivalsBeaten).toEqual({ before: 0, after: 1 });
  });
});

describe("an uneven trade", () => {
  it("fills my free spot in a 2-for-1, at 1.2 and at 2.1 streamers", () => {
    const { streamers, mine, theirs } = season(trade(["good", "fair"], ["star"]));
    expect(streamers).toEqual(["fa-1", "fa-2", "fa-3"]);
    expect(mine.outcomes.map((outcome) => outcome.streamersPerSpot)).toEqual([1.2, 2.1]);
    // 3 x (30 - 34 + 1.2 x 12) and 3 x (30 - 34 + 2.1 x 12); the plain sum would be -12.
    expect(weekly(mine, PTS)).toEqual([31.2, 63.6]);
    expect(weekly(theirs, PTS)).toEqual([-31.2, -63.6]);
    expect(weekly(mine, FG, STAT.fga)).toEqual([22.8, 44.4]);
  });

  it("fills their free spot in a 1-for-2", () => {
    const { mine, theirs } = season(trade(["star"], ["good", "fair"]));
    expect(weekly(mine, PTS)).toEqual([-31.2, -63.6]);
    expect(weekly(theirs, PTS)).toEqual([31.2, 63.6]);
  });

  it("fills both free spots in a 3-for-1", () => {
    // 3 x (30 - 36 + 2 x 1.2 x 12) and 3 x (30 - 36 + 2 x 2.1 x 12).
    const { mine } = season(trade(["good", "fair", "weak"], ["star"]));
    expect(weekly(mine, PTS)).toEqual([68.4, 133.2]);
  });

  it("averages the streamers there are when fewer than three qualify, and names them", () => {
    const two = { ...PERIOD, available: AVAILABLE.slice(2) };
    const { streamers, mine } = season(trade(["good", "fair"], ["star"]), LEAGUE, two);
    expect(streamers).toEqual(["fa-1", "fa-2"]);
    expect(weekly(mine, PTS)[0]).toBe(34.8);
  });

  it("is unknown without any streamer, and never a plain sum", () => {
    const none = { ...PERIOD, available: [] };
    const { mine, theirs } = season(trade(["good", "fair"], ["star"]), LEAGUE, none);
    for (const outcome of [...mine.outcomes, ...theirs.outcomes]) {
      expect(outcome.rivalsBeaten.after).toBeNull();
      expect(outcome.rivalsBeaten.before).not.toBeNull();
      for (const row of outcome.categories) {
        expect(Object.values(row.weeklyChange).every((value) => value === null)).toBe(true);
        expect(row.unknown).toEqual({ reason: "no-streamer", playerKeys: [] });
      }
    }
  });

  it("leaves out a streamer with fewer than 4 games", () => {
    const hot = player("fa-hot", { fgm: 20, fga: 20, pts: 60, to: 0 }, 3);
    const period = { ...PERIOD, available: [...AVAILABLE, hot] };
    const { streamers } = season(trade(["good", "fair"], ["star"]), LEAGUE, period);
    expect(streamers).toEqual(["fa-1", "fa-2", "fa-3"]);
  });
});

describe("punts", () => {
  const punting = { teamKey: "me", punts: new Set([TO]) };

  it("leaves my punt out of my total only, and still returns the category", () => {
    const proposed = trade(["fair"], ["good"]);
    const { mine, theirs } = season({ ...proposed, mine: punting });
    const plain = season(proposed);
    expect(mine.outcomes[0].categories.map((row) => [row.statId, row.counted])).toEqual([
      [FG, true],
      [PTS, true],
      [TO, false],
    ]);
    // FG% 1 and points 1.5; turnovers' 1.5 is left out.
    expect(mine.outcomes[0].rivalsBeaten.before).toBe(2.5);
    expect(plain.mine.outcomes[0].rivalsBeaten.before).toBe(4);
    expect(theirs).toEqual(plain.theirs);
  });

  it("applies their punts to their side only, scores included", () => {
    const proposed = trade(["good", "fair"], ["star"]);
    const theirPunts = { teamKey: "them", punts: new Set([PTS]) };
    const { streamers, mine, theirs } = season({ ...proposed, theirs: theirPunts });
    const plain = season(proposed);
    expect(streamers).toEqual(plain.streamers);
    expect(mine).toEqual(plain.mine);
    expect(theirs.players).not.toEqual(plain.theirs.players);
    expect(category(theirs.outcomes[0], PTS).counted).toBe(false);
  });

  it("has no total when every category is punted", () => {
    const all = { teamKey: "me", punts: new Set([FG, PTS, TO]) };
    const { mine } = season(trade(["fair"], ["good"], { mine: all }));
    expect(mine.outcomes[0].rivalsBeaten).toEqual({ before: null, after: null });
    expect(mine.players[0].score).toBeNull();
  });
});

describe("players worth less than a streamer", () => {
  it("flags them on both sides", () => {
    const { mine, theirs } = season(trade(["weak"], ["good"]));
    for (const side of [mine, theirs]) {
      expect(side.players.map((row) => [row.playerKey, row.belowStreamer])).toEqual([
        ["good", false],
        ["weak", true],
      ]);
    }
  });
});

describe("unknown numbers", () => {
  it("names the traded player whose stat is missing and leaves the other categories known", () => {
    const rostered = [...ROSTERED, player("gap", { fgm: 5, fga: 10, pts: 14 })];
    const { mine } = season(trade(["fair"], ["gap"]), LEAGUE, { ...PERIOD, rostered });
    const [outcome] = mine.outcomes;
    expect(category(outcome, TO)).toMatchObject({
      weeklyChange: { [TO]: null },
      seasonValue: { before: 100, after: null },
      rivalsBeaten: { before: 1.5, after: null },
      unknown: { reason: "player-stats-unknown", playerKeys: ["gap"] },
    });
    expect(category(outcome, PTS).unknown).toBeNull();
    expect(outcome.rivalsBeaten).toEqual({ before: 4, after: null });
    expect(mine.players.find((row) => row.playerKey === "gap")).toMatchObject({
      score: null,
      belowStreamer: null,
    });
  });

  it.each([
    ["has no games", [...ROSTERED, player("out", {}, 0)]],
    ["isn't among the rostered players", ROSTERED],
  ])("is unknown when a traded player %s", (_, rostered) => {
    const { mine } = season(trade(["fair"], ["out"]), LEAGUE, { ...PERIOD, rostered });
    expect(category(mine.outcomes[0], PTS).unknown).toEqual({
      reason: "player-stats-unknown",
      playerKeys: ["out"],
    });
  });

  it("says whose total is missing", () => {
    const teams = LEAGUE.teams.map((team) =>
      team.teamKey === "them" ? { ...team, totals: { ...team.totals, [PTS]: null } } : team
    );
    const { mine, theirs } = season(trade(["fair"], ["good"]), { ...LEAGUE, teams });
    expect(category(mine.outcomes[0], PTS)).toMatchObject({
      seasonValue: { before: 1000, after: 1036 },
      rivalsBeaten: { before: null, after: null },
      unknown: { reason: "rival-value-unknown" },
    });
    expect(category(theirs.outcomes[0], PTS).unknown?.reason).toBe("team-value-unknown");
  });

  it("has no result for a team that isn't in the league", () => {
    const stranger = { teamKey: "stranger", punts: NO_PUNTS };
    const { mine } = season(trade(["fair"], ["good"], { mine: stranger }));
    expect(category(mine.outcomes[0], PTS).unknown?.reason).toBe("team-value-unknown");
  });

  it("returns a category the app can't build, outside the total", () => {
    const league = withCategories([...CATEGORIES, CATEGORY.mpg]);
    const { mine } = season(trade(["fair"], ["good"]), league);
    expect(category(mine.outcomes[0], CATEGORY.mpg.statId)).toEqual({
      statId: CATEGORY.mpg.statId,
      counted: false,
      weeklyChange: {},
      seasonValue: { before: null, after: null },
      rivalsBeaten: { before: null, after: null },
      unknown: { reason: "category-not-supported", playerKeys: [] },
    });
    expect(mine.outcomes[0].rivalsBeaten.before).toBe(4);
  });
});

describe("the two periods", () => {
  it("are compared apart, each with its own streamers, on the same season totals", () => {
    const last14: TradePeriod = {
      rostered: ROSTERED.map((row) =>
        row.playerKey === "good" ? player("good", { fgm: 8, fga: 12, pts: 26, to: 2 }, 6) : row
      ),
      available: [player("fa-recent", { fgm: 5, fga: 10, pts: 13, to: 1 }, 6)],
    };
    const proposed = trade(["good", "fair"], ["star"]);
    const result = evaluateTrade(proposed, LEAGUE, { season: PERIOD, last14 });
    expect(result.season).toEqual(season(proposed));
    expect(result.last14.streamers).toEqual(["fa-recent"]);
    // 3 x (30 - 40 + 1.2 x 13).
    expect(weekly(result.last14.mine, PTS)[0]).toBe(16.8);
    expect(category(result.last14.mine.outcomes[0], PTS).seasonValue).toEqual({
      before: 1000,
      after: 1033.6,
    });
  });
});

describe("the same trade", () => {
  it("gives the same result however players and teams are listed", () => {
    // Thirds and tenths, whose float sums depend on the order they are added in.
    const uneven = ROSTERED.map((row, index) =>
      player(row.playerKey, { fgm: 4 + index / 3, fga: 10.1, pts: 14.1 + index * 0.7, to: 1.1 }, 7)
    );
    const forwards = season(trade(["good", "fair", "weak"], ["star"]), LEAGUE, {
      rostered: uneven,
      available: AVAILABLE,
    });
    const backwards = season(
      trade(["weak", "fair", "good"], ["star"]),
      { ...LEAGUE, teams: [...LEAGUE.teams].reverse() },
      { rostered: [...uneven].reverse(), available: [...AVAILABLE].reverse() }
    );
    expect(backwards).toEqual(forwards);
  });

  it("breaks a tie between streamers by player key", () => {
    const same = { fgm: 4, fga: 8, pts: 12, to: 1 };
    const available = ["d", "b", "c", "a"].map((key) => player(key, same));
    const { streamers } = season(trade(["good", "fair"], ["star"]), LEAGUE, {
      ...PERIOD,
      available,
    });
    expect(streamers).toEqual(["a", "b", "c"]);
  });

  it("is the mirror image from the other team's side", () => {
    const { mine, theirs } = season(trade(["good", "fair"], ["star"]));
    const mirrored = season({
      ...trade(["star"], ["good", "fair"]),
      mine: { teamKey: "them", punts: NO_PUNTS },
      theirs: { teamKey: "me", punts: NO_PUNTS },
    });
    expect(mirrored.theirs).toEqual(mine);
    expect(mirrored.mine).toEqual(theirs);
  });

  it("uses no verdict words", () => {
    const text = JSON.stringify(season(trade(["good", "fair"], ["star"]))).replaceAll('"good"', "");
    expect(text).not.toMatch(/\b(good|bad|fair|unfair|accept|reject|win|lose)\b(?!")/i);
  });
});
