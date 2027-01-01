import { describe, expect, it } from "vitest";
import { addDays, addTotals, forecastWeek, winsAdded } from "../../../shared/domain";
import {
  beats,
  searchPlans,
  type ScoredPlan,
  type SearchInput,
  type SearchPlayer,
} from "../../../shared/domain/stream-search";
import { addedTotals } from "../../../shared/domain/win-additions";
import { PUNTS, shareOf } from "../../support/streaming";
import { AVERAGES, buildSnapshot, seasonOf } from "../../support/week-forecast";

const forecast = forecastWeek(buildSnapshot({ punts: PUNTS }));
const MONDAY = "2027-01-04";
const week = (length: number) => Array.from({ length }, (_, day) => addDays(MONDAY, day));

/** Repeatable made-up numbers between 0 and 1. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** Made-up players of mixed strength who each play about half the nights. */
function pool(seed: number, size: number, nights: readonly string[]): SearchPlayer[] {
  const next = numbers(seed);
  const types = Object.values(AVERAGES);
  return Array.from({ length: size }, (_, index) => {
    const stats = Object.entries(types[index % types.length]).map(
      ([stat, value]) => [stat, value * (0.2 + 0.6 * next())] as const
    );
    const own = nights.filter(() => next() < 0.5);
    return {
      playerKey: `466.p.${index + 1}`,
      season: seasonOf(Object.fromEntries(stats), 20),
      nights: own.length > 0 ? own : [nights[index % nights.length]],
    };
  });
}

const search = (input: Partial<SearchInput> & Pick<SearchInput, "players">) =>
  searchPlans({ forecast, adds: 3, waiverDays: 1, ...input });

/** Every player's best gain over every legal plan, by trying them all. */
function exhaustive({ players, adds, waiverDays }: Omit<SearchInput, "forecast">): number[] {
  const dates = [...new Set(players.flatMap(({ nights }) => nights))].sort();
  const best = players.map(() => -Infinity);
  type Turn = { player: number; from: string; to: string };
  const cleared = (turns: readonly Turn[], player: number, date: string) => {
    const last = turns.findLastIndex((turn) => turn.player === player);
    const next = turns[last + 1];
    return (
      last === -1 ||
      (next !== undefined && waiverDays !== null && date >= addDays(next.from, waiverDays))
    );
  };
  const extend = (turns: readonly Turn[], totals: ReturnType<typeof addedTotals>) => {
    players.forEach(({ nights, season }, player) => {
      const after = turns.length === 0 ? "" : turns[turns.length - 1].to;
      for (const from of nights.filter((date) => date > after && cleared(turns, player, date))) {
        nights
          .filter((date) => date >= from)
          .forEach((to, games) => {
            const added = addedTotals(forecast.pool.categories, season, games + 1);
            const sum = turns.length === 0 ? added : addTotals(totals, added);
            const all = [...turns, { player, from, to }];
            const first = all[0].player;
            best[first] = Math.max(best[first], winsAdded(forecast, sum) ?? NaN);
            if (all.length < adds) {
              extend(all, sum);
            }
          });
      }
    });
  };
  expect(dates.length).toBeLessThanOrEqual(5);
  extend([], {});
  return best;
}

describe("searchPlans", () => {
  // Small enough to try every plan. The search may miss a better one, and never claims more than exists.
  it.each([0, 2, null])("never beats trying every plan, %s waiver days", (waiverDays) => {
    const losses = Array.from({ length: 20 }, (_, index) => {
      const players = pool(index + 1, 5, week(5));
      const best = exhaustive({ players, adds: 3, waiverDays });
      return search({ players, waiverDays }).within[2].map(({ gain }, player) => {
        expect(gain).toBeLessThanOrEqual(best[player] + 1e-9);
        return best[player] - gain;
      });
    }).flat();
    // A guard, not a promise: a few made-up games swing this short week far more than free agents
    // swing a real one. The losses measured on real weeks are in the target state.
    expect(losses.reduce((sum, loss) => sum + loss, 0) / losses.length).toBeLessThan(0.03);
  });

  it("is exact with one add", () => {
    const players = pool(9, 8, week(5));
    const best = exhaustive({ players, adds: 1, waiverDays: 1 });
    search({ players, adds: 1 }).within[0].forEach(({ gain }, index) =>
      expect(gain).toBeCloseTo(best[index], 9)
    );
  });

  it("plans only turns with a game, in order, without sharing a night", () => {
    const players = pool(4, 30, week(7));
    const { dates, within } = search({ players, adds: 7 });
    for (const { runs } of within[6]) {
      runs.forEach(({ player, from, to }, index) => {
        expect(players[player].nights).toContain(dates[from]);
        expect(to).toBeGreaterThan(from);
        expect(from).toBeGreaterThanOrEqual(index === 0 ? 0 : runs[index - 1].to);
      });
    }
  });

  it("never lowers a player's gain with more adds, and gives a smaller cap the same answer", () => {
    const players = pool(5, 40, week(7));
    const { within } = search({ players, adds: 7 });
    within
      .slice(1)
      .forEach((plans, index) =>
        plans.forEach(({ gain }, player) =>
          expect(gain).toBeGreaterThanOrEqual(within[index][player].gain)
        )
      );
    expect(search({ players, adds: 3 }).within).toEqual(within.slice(0, 3));
  });

  it("finishes 14 adds over two weeks with the same answer each time", () => {
    const players = pool(6, 60, week(14));
    const first = search({ players, adds: 14 });
    expect(first.within).toHaveLength(14);
    expect(search({ players, adds: 14 })).toEqual(first);
  });

  it("brings a dropped player back only after the league's waiver days", () => {
    const [one, two, three] = week(3);
    // The star plays the first and last night; someone else is needed in between.
    const players = [
      { playerKey: "466.p.1", season: shareOf("guard", 0.9), nights: [one, three] },
      { playerKey: "466.p.2", season: shareOf("guard", 0.5), nights: [two] },
      { playerKey: "466.p.3", season: shareOf("guard", 0.3), nights: [three] },
    ];
    const followers = (waiverDays: number | null) =>
      search({ players, waiverDays }).within[2][0].runs.map(({ player }) => player);
    expect(followers(0)).toEqual([0, 1, 0]);
    expect(followers(1)).toEqual([0, 1, 0]);
    // Two days on waivers, or unknown: holding the star beats or equals handing the last night to another.
    expect(followers(2)).not.toEqual([0, 1, 0]);
    expect(followers(null)).toEqual(followers(2));
  });
});

describe("beats", () => {
  const plan = (adds: number, gain: number): ScoredPlan => ({
    gain,
    runs: Array.from({ length: adds }, (_, from) => ({ player: from, from, to: from + 1 })),
  });
  const bestWithin = (plans: readonly ScoredPlan[]) =>
    plans.map((_, cap) =>
      plans
        .slice(0, cap + 1)
        .reduce<ScoredPlan | undefined>((best, one) => (beats(one, best) ? one : best), undefined)
    );

  it("keeps an earlier winner when one more add would cost something", () => {
    const best = bestWithin([plan(1, 0), plan(2, 0.3), plan(3, 0.28)]);
    expect(best.map((one) => one?.gain)).toEqual([0, 0.3, 0.3]);
    expect(best.map((one) => one?.runs.length)).toEqual([1, 2, 2]);
  });

  it("looks past a flat step", () => {
    const gains = bestWithin([plan(1, 0.3), plan(2, 0.3), plan(3, 0.4)]).map((one) => one?.gain);
    expect(gains).toEqual([0.3, 0.3, 0.4]);
  });

  it("prefers fewer adds for the same gain, in any order", () => {
    expect(beats(plan(2, 0.3), plan(1, 0.3))).toBe(false);
    expect(beats(plan(1, 0.3), plan(2, 0.3))).toBe(true);
  });
});
