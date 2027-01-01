/**
 * The best plan for one open roster spot with each available player added first
 * (FAN-251). Two ways of planning propose plans and every one is scored on the
 * full forecast, so a plan is never credited with more than it brings. It is a
 * bounded search, not an exhaustive one: a better plan can exist.
 */
import type { StatTotals } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import { addDays } from "./nba-date";
import { oneGameScore, roundOff } from "./pickup-ranking";
import { addTotals } from "./projected-totals";
import { countBefore, firstRun, nextRun, runTable, type Run, type RunTable } from "./stream-runs";
import { addedTotals, forecastWith, gameValue, winsAdded } from "./win-additions";
import type { WeekForecast } from "./win-forecast";

/** An available player with a known season average and at least one night they would fill. */
export interface SearchPlayer {
  readonly playerKey: string;
  readonly season: PeriodTotals;
  /** The open nights they would fill. */
  readonly nights: readonly string[];
}

/** What the search works from. Players come in the order that breaks ties. */
export interface SearchInput {
  readonly forecast: WeekForecast;
  readonly players: readonly SearchPlayer[];
  /** The most adds a plan may use, at least 1. */
  readonly adds: number;
  /** Days a dropped player stays on waivers; null when unknown, and then nobody comes back. */
  readonly waiverDays: number | null;
}

/** A plan and the category wins it adds, rounded to 9 decimals so float noise separates nothing. */
export interface ScoredPlan {
  readonly runs: readonly Run[];
  readonly gain: number;
}

/** The dates runs index into, and each player's best plan within 1, 2, … adds. */
export interface SearchResult {
  readonly dates: readonly string[];
  /** `within[adds - 1][player]`. More adds never lower a player's gain. */
  readonly within: readonly (readonly ScoredPlan[])[];
}

/** How many of the best players are planned again with new weights after every run. */
const REPLANNED = 12;

/** Whether a plan beats another: more wins, or as many with fewer adds. */
export function beats(plan: ScoredPlan, other: ScoredPlan | undefined): boolean {
  return (
    other === undefined ||
    plan.gain > other.gain ||
    (plan.gain === other.gain && plan.runs.length < other.runs.length)
  );
}

/**
 * Adds the best following runs until the adds or the nights run out. A run by
 * the player already in the spot isn't another add: they just stay longer.
 */
function extend(runs: Run[], adds: number, tableFor: () => RunTable): void {
  while (runs.length < adds) {
    const last = runs[runs.length - 1];
    const next = nextRun(tableFor(), adds - runs.length, last.to);
    if (next === null) {
      return;
    }
    if (next.player === last.player) {
      runs[runs.length - 1] = { ...last, to: next.to };
    } else {
      runs.push(next);
    }
  }
}

/** One search's working memory. Every step depends only on the input, so a run always repeats. */
class StreamSearch {
  private readonly dates: readonly string[];
  private readonly counts: readonly (readonly number[])[];
  private readonly nothing: StatTotals;
  private readonly values: readonly number[];
  private readonly table: RunTable;
  private readonly tables = new Map<string, RunTable>();
  /** What each player brings in a number of games, filled as needed. */
  private readonly totals: readonly (StatTotals | undefined)[][];
  private readonly best: ScoredPlan[] = [];

  constructor(private readonly input: SearchInput) {
    const { players, forecast, adds } = input;
    this.dates = [...new Set(players.flatMap(({ nights }) => nights))].sort();
    this.counts = players.map(({ nights }) =>
      countBefore(this.dates.map((date) => nights.includes(date)))
    );
    this.totals = players.map(() => []);
    this.nothing = Object.fromEntries(Object.keys(forecast.mine).map((statId) => [statId, 0]));
    this.values = this.valuesAt(forecast);
    this.table = runTable(this.values, this.counts, this.dates.length, adds);
  }

  run(): SearchResult {
    const { players, adds } = this.input;
    const within: ScoredPlan[][] = [];
    for (let allowed = 1; allowed <= adds; allowed += 1) {
      const firsts = players.map((_, player) => this.first(player, allowed));
      firsts.forEach((first) => this.keep(this.withFixedWeights(first, allowed)));
      if (allowed > 1) {
        const order = players
          .map((_, player) => player)
          .sort((a, b) => this.best[b].gain - this.best[a].gain || a - b);
        order
          .slice(0, REPLANNED)
          .forEach((player) => this.keep(this.withNewWeights(firsts[player], allowed)));
      }
      within.push([...this.best]);
    }
    return { dates: this.dates, within };
  }

  /** One game's value for each player; when nothing is left to sway, every category counts the same. */
  private valuesAt(forecast: WeekForecast): number[] {
    const { pool, punts, categories } = forecast;
    const known = new Set(
      Object.keys(categories).filter((statId) => categories[statId].kind === "forecast")
    );
    return this.input.players.map(
      ({ season }) => gameValue(forecast, season) ?? oneGameScore(pool, season, punts, known) ?? 0
    );
  }

  private first(player: number, adds: number): Run {
    const own = { index: player, value: this.values[player], counts: this.counts[player] };
    const run = firstRun(this.table, own, adds);
    if (run === null) {
      throw new Error("A searched player has no night to fill");
    }
    return run;
  }

  /**
   * The best followers by the weights as they are now. When one would come back
   * before clearing waivers, the plan up to them stands and the rest is chosen
   * again without them until they clear.
   */
  private withFixedWeights(first: Run, adds: number): Run[] {
    const blocked = new Map<number, number>();
    let runs = [first];
    extend(runs, adds, () => this.table);
    for (let at = this.firstTooSoon(runs); at !== -1; at = this.firstTooSoon(runs)) {
      const { player } = runs[at];
      runs = runs.slice(0, at);
      blocked.set(player, this.backNight(player, runs));
      extend(runs, adds, () => this.fixedTable(blocked));
    }
    return runs;
  }

  /** The table for the weights as they are now, without some players until the night they are back. */
  private fixedTable(blocked: ReadonlyMap<number, number>): RunTable {
    const key = [...blocked]
      .sort(([a], [b]) => a - b)
      .map(([player, back]) => `${player}:${back}`)
      .join(" ");
    return this.remember(`fixed ${key}`, () => this.tableOf(this.values, blocked));
  }

  /** The best followers, with the weights worked out again after every run. */
  private withNewWeights(first: Run, adds: number): Run[] {
    const runs = [first];
    extend(runs, adds, () => {
      const key = runs.map(({ player, from, to }) => `${player}:${from}-${to}`).join(" ");
      return this.remember(`moving ${key}`, () => {
        const values = this.valuesAt(forecastWith(this.input.forecast, this.totalsOf(runs)));
        const back = runs.map(({ player }) => [player, this.backNight(player, runs)] as const);
        return this.tableOf(values, new Map(back));
      });
    });
    return runs;
  }

  /** Keeps each table, because many plans start alike. */
  private remember(key: string, make: () => RunTable): RunTable {
    const known = this.tables.get(key) ?? make();
    this.tables.set(key, known);
    return known;
  }

  private tableOf(values: readonly number[], blocked: ReadonlyMap<number, number>): RunTable {
    const counts = [...this.counts];
    blocked.forEach((back, player) => {
      const own = this.counts[player];
      counts[player] = own.map((count) => Math.max(count - own[back], 0));
    });
    return runTable(values, counts, this.dates.length, this.input.adds);
  }

  /**
   * The first night a player in the plan can come back: once they clear the
   * waivers they went on when the run after their last one began. The player
   * still in the spot counts as dropped when their run ends.
   */
  private backNight(player: number, runs: readonly Run[]): number {
    const last = runs.findLastIndex((run) => run.player === player);
    const dropped = runs[last + 1]?.from ?? runs[last].to;
    const { waiverDays } = this.input;
    if (waiverDays === null || dropped >= this.dates.length) {
      return this.dates.length;
    }
    const clears = addDays(this.dates[dropped], waiverDays);
    const night = this.dates.findIndex((date) => date >= clears);
    return night === -1 ? this.dates.length : night;
  }

  /** The first run by someone who hasn't cleared waivers since the plan dropped them; -1 when there is none. */
  private firstTooSoon(runs: readonly Run[]): number {
    return runs.findIndex(({ player, from }, index) => {
      const before = runs.slice(0, index);
      return (
        before.some((earlier) => earlier.player === player) && this.backNight(player, before) > from
      );
    });
  }

  /** What a run brings, kept because the same runs come up in many plans. */
  private runTotals({ player, from, to }: Run): StatTotals {
    const games = this.counts[player][to] - this.counts[player][from];
    const own = this.totals[player];
    own[games] ??= addedTotals(
      this.input.forecast.pool.categories,
      this.input.players[player].season,
      games
    );
    return own[games];
  }

  private totalsOf(runs: readonly Run[]): StatTotals {
    return runs.reduce((sum, run) => addTotals(sum, this.runTotals(run)), this.nothing);
  }

  /** Scores a plan and every shorter version of it, and keeps the player's best so far. */
  private keep(runs: readonly Run[]): void {
    const { player } = runs[0];
    let totals = this.nothing;
    runs.forEach((run, index) => {
      totals = addTotals(totals, this.runTotals(run));
      const gain = winsAdded(this.input.forecast, totals);
      if (gain === null) {
        throw new Error("A searched player lacks a stat that counts");
      }
      const plan = { runs: runs.slice(0, index + 1), gain: roundOff(gain) };
      if (beats(plan, this.best[player])) {
        this.best[player] = plan;
      }
    });
  }
}

/** Every player's best plan as the next add, for each number of adds up to the most allowed. */
export function searchPlans(input: SearchInput): SearchResult {
  return new StreamSearch(input).run();
}
