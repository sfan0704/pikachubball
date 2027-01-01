/**
 * The available players for this week (FAN-252): the order one open roster
 * spot gives (`planStreaming`), which the screen and the agents both read. In
 * a week without an opponent there is nothing to win, so they go by what their
 * games add, every category counting the same.
 */
import {
  competitionRanks,
  mayPlay,
  nightsFor,
  nightsForAdds,
  planStreaming,
  rankStreams,
  type PeriodTotals,
  type StreamCandidate,
  type StreamingOrder,
  type StreamPlan,
  type WeekForecast,
} from "../../../shared/domain";
import type { PoolPlayer } from "../player-pool";
import { workedOutFact } from "../report-section";
import { datesLeft } from "./report-actions-lineup";
import {
  RANKED_ROWS,
  rankingOut,
  unrankedCounts,
  type PickupInputs,
} from "./report-actions-ranking";
import type { ActionsRead } from "./report-actions-reads";

/** An available player either list may rank. */
export interface Candidate {
  readonly playerKey: string;
  readonly period: PeriodTotals;
  readonly row: PoolPlayer;
}

/** Who may be ranked, whom both lists leave out, and how a player is shown. */
interface Pool {
  readonly candidates: readonly Candidate[];
  readonly leftOut: { readonly outForSeason: number; readonly tooFewGames: number };
  readonly detail: (playerKey: string) => object;
}

function streamCandidate(read: ActionsRead, { playerKey, period, row }: Candidate) {
  const { player, ownership } = row;
  return {
    playerKey,
    positions: player.positions,
    designation: player.injuryToday?.designation ?? null,
    season: period,
    dates: datesLeft(read, player.nbaTeam),
    clearsOn: ownership.kind === "waivers" ? ownership.clearsOn : null,
  } satisfies StreamCandidate;
}

/** Every category's chance by stat id; null without a forecast. */
function chancesOf(categories: WeekForecast["categories"]): Record<string, number | null> {
  return Object.fromEntries(
    Object.entries(categories).map(([statId, one]) => [
      statId,
      one.kind === "forecast" ? one.chance : null,
    ])
  );
}

/** What the plan that starts with this player brings. Later adds are counted, never named. */
function planOut(plan: StreamPlan) {
  return {
    countedNights: plan.countedNights,
    unusedNights: plan.unusedNights,
    plan: {
      winsAdded: plan.gain,
      ownWinsAdded: plan.ownGain,
      plannedAdds: plan.plannedAdds,
      startOn: plan.startOn,
      chancesAfterOwnNights: chancesOf(plan.afterOwn),
      chancesAfterLaterAdds: chancesOf(plan.afterAll),
    },
  };
}

type Ordered = Extract<StreamingOrder, { kind: "ordered" }>;

/** The order's best rows, with the adds it may use and what each more brings. */
function orderedOut(
  { allowance, hypothetical, gainByAdds, players, leftOut }: Ordered,
  pool: Pool
) {
  const out = leftOut.filter(({ reason }) => reason === "out").length;
  const ranks = competitionRanks(
    players.map(({ gain }) => gain),
    "higher"
  );
  return {
    leftOut: { ...pool.leftOut, out },
    order: {
      kind: "streaming" as const,
      addsAllowed: allowance.adds,
      limitedBy: allowance.limitedBy,
      hypothetical,
      winsByAdds: gainByAdds.map(({ adds, gain, marginalGain }) => ({
        adds,
        winsAdded: gain,
        thisAddBrings: marginalGain,
      })),
    },
    playersRanked: players.length,
    playersUnranked: unrankedCounts(leftOut.filter(({ reason }) => reason !== "out")),
    players: players.slice(0, RANKED_ROWS).map((plan, index) =>
      workedOutFact(`${plan.playerKey}.thisWeek`, "estimate", {
        rank: ranks[index],
        ...planOut(plan),
        ...pool.detail(plan.playerKey),
      })
    ),
  };
}

/** Why there is no order; nobody is listed then, rather than in an order that means nothing. */
function withoutOrder(order: Exclude<StreamingOrder, Ordered>, { leftOut }: Pool) {
  return {
    leftOut,
    order: {
      kind: "none" as const,
      reason: order.reason,
      ...(order.reason === "limit-unreadable" ? { limits: order.limits } : {}),
    },
    playersRanked: 0,
    playersUnranked: {},
    players: [],
  };
}

/** The players with a game that fits an open slot, by what those games add. */
function equalWeightsOut({ read, punts, nights, scales }: PickupInputs, pool: Pool) {
  const playing = pool.candidates.filter(({ row }) =>
    mayPlay(row.player.injuryToday?.designation ?? null)
  );
  const open = nights === null ? null : nightsForAdds(nights, read.rules);
  const fitting = new Map(
    playing.flatMap((candidate) => {
      const { positions, dates, clearsOn } = streamCandidate(read, candidate);
      return open === null || dates === null
        ? []
        : [[candidate.playerKey, nightsFor(open, { positions, dates, clearsOn })] as const];
    })
  );
  const games = new Map([...fitting].map(([playerKey, dates]) => [playerKey, dates.length]));
  const ranking = rankStreams(scales.season, playing, punts, games);
  return {
    leftOut: { ...pool.leftOut, out: pool.candidates.length - playing.length },
    order: { kind: "equal-weights" as const, reason: "no-opponent" as const },
    ...rankingOut(ranking, { name: "thisWeek", status: "estimate" }, ({ playerKey }) => ({
      ...pool.detail(playerKey),
      countedNights: fitting.get(playerKey) ?? [],
      unusedNights: [],
      plan: null,
    })),
  };
}

/** `availableThisWeek`: who is listed, in which order, or why there is none. */
export function thisWeekOut(inputs: PickupInputs, pool: Pool) {
  const { read, forecast, nights, balances } = inputs;
  if (forecast === null) {
    return equalWeightsOut(inputs, pool);
  }
  const candidates = pool.candidates.map((candidate) => streamCandidate(read, candidate));
  const order = planStreaming({ forecast, nights, candidates, balances, rules: read.rules });
  return order.kind === "ordered" ? orderedOut(order, pool) : withoutOrder(order, pool);
}
