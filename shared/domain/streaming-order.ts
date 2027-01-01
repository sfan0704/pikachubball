/**
 * The order of the available players for the rest of a week (FAN-251): the
 * category wins one open roster spot adds when a player is added first and the
 * best available players follow. The screen and the agents read this one
 * result. Later adds are counted but never named, and nobody is named as a drop.
 */
import { addAllowance, type AddAllowance, type AddBalances } from "./add-allowance";
import type { StatTotals } from "./categories";
import type { PeriodTotals } from "./daily-stats";
import type { LeagueRules } from "./league-rules";
import { mayPlay } from "./open-slots";
import { roundOff } from "./pickup-ranking";
import { addTotals } from "./projected-totals";
import { nightsFor, nightsForAdds, type OpenNight } from "./stream-nights";
import type { Run } from "./stream-runs";
import {
  beats,
  searchPlans,
  type ScoredPlan,
  type SearchPlayer,
  type SearchResult,
} from "./stream-search";
import { addedTotals, forecastWith, winsAdded } from "./win-additions";
import type { WeekForecast } from "./win-forecast";

/** A player nobody has rostered. */
export interface StreamCandidate {
  readonly playerKey: string;
  readonly positions: readonly string[];
  /** Yahoo's injury tag now, null when healthy. */
  readonly designation: string | null;
  /** The season so far; null when it wasn't read. */
  readonly season: PeriodTotals | null;
  /** Their games this week that haven't tipped off; null when the schedule wasn't read. */
  readonly dates: readonly string[] | null;
  /** The day they clear waivers; null for a free agent. */
  readonly clearsOn: string | null;
}

/** What the order is worked out from, all read at one moment. */
export interface StreamingInput {
  /** Every category before any add. */
  readonly forecast: WeekForecast;
  /** The user's open nights from the same read, today first; null when they can't be told. */
  readonly nights: readonly OpenNight[] | null;
  readonly candidates: readonly StreamCandidate[];
  readonly balances: AddBalances;
  readonly rules: Pick<LeagueRules, "addsCountSameDay" | "waivers">;
}

/** Why an available player isn't in the order. */
export type StreamLeftOutReason =
  | "out"
  | "schedule-not-read"
  | "no-usable-night"
  | "average-not-read"
  | "no-games-played"
  | "missing-categories";

/** What adding one player first is worth. */
export interface StreamPlan {
  readonly playerKey: string;
  /** The category wins the whole plan adds; the order sorts by it. It can be negative. */
  readonly gain: number;
  /** The part this player's counted nights add alone. */
  readonly ownGain: number;
  /** The adds this plan uses, this player included. Planning again on a later day can change it. */
  readonly plannedAdds: number;
  /** Their first counted night. Later than their first unused night means the spot waits for them. */
  readonly startOn: string;
  readonly countedNights: readonly string[];
  /** Nights they would fill too, but before they start or after another planned add replaces them. */
  readonly unusedNights: readonly string[];
  /** Every category after their counted nights. */
  readonly afterOwn: WeekForecast["categories"];
  /** Every category after the later planned adds too. */
  readonly afterAll: WeekForecast["categories"];
}

/** The most the spot can add with up to this many adds, whoever comes first. */
export interface GainByAdds {
  readonly adds: number;
  /** Never below 0: adding nobody is always possible. */
  readonly gain: number;
  /** What this add brings over one fewer. */
  readonly marginalGain: number;
  /** The adds the best plan uses; fewer than `adds` when more don't help. */
  readonly plannedAdds: number;
}

/** The order for this week, or why there is none. */
export type StreamingOrder =
  | {
      readonly kind: "ordered";
      readonly allowance: Extract<AddAllowance, { kind: "known" }>;
      /** No adds are left, so the order shows what one add would do. */
      readonly hypothetical: boolean;
      /** Every category before any add. */
      readonly now: WeekForecast["categories"];
      /** One entry for each number of adds, from 1. */
      readonly gainByAdds: readonly GainByAdds[];
      /** Best first; equal gains go by fewer planned adds, then the lowest player id. */
      readonly players: readonly StreamPlan[];
      readonly leftOut: readonly LeftOutPlayer[];
    }
  | {
      readonly kind: "none";
      /** No category the user hasn't punted can be told; each says why. */
      readonly reason: "no-forecast";
      readonly now: WeekForecast["categories"];
    }
  | {
      readonly kind: "none";
      readonly reason: "limit-unreadable";
      readonly limits: Extract<AddAllowance, { kind: "unreadable" }>["limits"];
    }
  | {
      readonly kind: "none";
      /** Every category is punted; no available player has a night that fits; or nobody can change a chance. */
      readonly reason: "all-punted" | "no-usable-night" | "settled";
    };

/** An available player the order leaves out, never given a zero instead. */
export interface LeftOutPlayer {
  readonly playerKey: string;
  readonly reason: StreamLeftOutReason;
}

/** Lowest player id first, by number, so that "p.9" comes before "p.10". */
function byPlayerId(a: { playerKey: string }, b: { playerKey: string }): number {
  return a.playerKey.localeCompare(b.playerKey, "en", { numeric: true });
}

/** The player with the nights they'd fill, or why they're left out. */
function searchable(
  candidate: StreamCandidate,
  open: readonly OpenNight[],
  forecast: WeekForecast
): SearchPlayer | LeftOutPlayer {
  const { playerKey, positions, designation, season, dates, clearsOn } = candidate;
  const leftOut = (reason: StreamLeftOutReason) => ({ playerKey, reason });
  if (!mayPlay(designation)) {
    return leftOut("out");
  }
  if (dates === null) {
    return leftOut("schedule-not-read");
  }
  const nights = nightsFor(open, { positions, dates, clearsOn });
  if (nights.length === 0) {
    return leftOut("no-usable-night");
  }
  if (season === null) {
    return leftOut("average-not-read");
  }
  if (season.gamesPlayed === 0) {
    return leftOut("no-games-played");
  }
  const oneGame = addedTotals(forecast.pool.categories, season, 1);
  return winsAdded(forecast, oneGame) === null
    ? leftOut("missing-categories")
    : { playerKey, season, nights };
}

/** The best gain for each number of adds, whoever is added first. */
export function gainsByAdds(within: SearchResult["within"]): GainByAdds[] {
  const nobody: ScoredPlan = { runs: [], gain: 0 };
  const best = within.map((plans) =>
    plans.reduce((leader, plan) => (beats(plan, leader) ? plan : leader), nobody)
  );
  return best.map(({ gain, runs }, index) => ({
    adds: index + 1,
    gain,
    marginalGain: roundOff(gain - (index === 0 ? 0 : best[index - 1].gain)),
    plannedAdds: runs.length,
  }));
}

/** One player's plan as both readers show it, without the names of later adds. */
function planOut(
  forecast: WeekForecast,
  players: readonly SearchPlayer[],
  dates: readonly string[],
  { runs, gain }: ScoredPlan
): StreamPlan {
  const nightsOf = ({ player, from, to }: Run) =>
    players[player].nights.filter((night) => dates.slice(from, to).includes(night));
  const totalsOf = (run: Run) =>
    addedTotals(forecast.pool.categories, players[run.player].season, nightsOf(run).length);
  const own = totalsOf(runs[0]);
  const all = runs.slice(1).map(totalsOf).reduce<StatTotals>(addTotals, own);
  const { playerKey, nights } = players[runs[0].player];
  const countedNights = nightsOf(runs[0]);
  return {
    playerKey,
    gain,
    ownGain: roundOff(winsAdded(forecast, own) ?? 0),
    plannedAdds: runs.length,
    startOn: countedNights[0],
    countedNights,
    unusedNights: nights.filter((night) => !countedNights.includes(night)),
    afterOwn: forecastWith(forecast, own).categories,
    afterAll: forecastWith(forecast, all).categories,
  };
}

/** Why no player could be ordered whatever the limits and nights; null when they can. */
function withoutChances({ pool, punts, categories }: WeekForecast): StreamingOrder | null {
  const counted = pool.categories.filter(({ statId }) => !punts.has(statId));
  if (counted.length === 0) {
    return { kind: "none", reason: "all-punted" };
  }
  return counted.some(({ statId }) => categories[statId].kind === "forecast")
    ? null
    : { kind: "none", reason: "no-forecast", now: categories };
}

/** The available players split into those the search takes, lowest id first, and those left out. */
function split(
  candidates: readonly StreamCandidate[],
  open: readonly OpenNight[],
  forecast: WeekForecast
) {
  const all = [...candidates]
    .sort(byPlayerId)
    .map((candidate) => searchable(candidate, open, forecast));
  return {
    players: all.filter((one): one is SearchPlayer => "nights" in one),
    leftOut: all.filter((one): one is LeftOutPlayer => "reason" in one),
  };
}

/**
 * The available players by what one open spot is worth when each is added
 * first, over every number of adds the limits allow. The limits are ceilings:
 * a plan uses fewer adds when more don't help. The production lost by dropping
 * someone isn't in it.
 */
export function planStreaming(input: StreamingInput): StreamingOrder {
  const { forecast, nights, candidates, balances, rules } = input;
  const none = withoutChances(forecast);
  if (none !== null) {
    return none;
  }
  if (nights === null) {
    throw new Error("A week with a forecast has a lineup the app knows");
  }
  const { players, leftOut } = split(candidates, nightsForAdds(nights, rules), forecast);
  const allowance = addAllowance(
    balances,
    players.flatMap(({ nights }) => nights)
  );
  if (allowance.kind === "unreadable") {
    return { kind: "none", reason: "limit-unreadable", limits: allowance.limits };
  }
  if (allowance.nights === 0) {
    return { kind: "none", reason: "no-usable-night" };
  }
  const hypothetical = allowance.adds === 0;
  const adds = hypothetical ? 1 : allowance.adds;
  const waiverDays = rules.waivers.days;
  const { dates, within } = searchPlans({ forecast, players, adds, waiverDays });
  const plans = [...within[adds - 1]];
  if (plans.every(({ gain }) => gain === 0)) {
    return { kind: "none", reason: "settled" };
  }
  // The search keeps the players' order, lowest id first, and a stable sort leaves equals in it.
  plans.sort((a, b) => b.gain - a.gain || a.runs.length - b.runs.length);
  return {
    kind: "ordered",
    allowance,
    hypothetical,
    now: forecast.categories,
    gainByAdds: gainsByAdds(within),
    players: plans.map((plan) => planOut(forecast, players, dates, plan)),
    leftOut,
  };
}
