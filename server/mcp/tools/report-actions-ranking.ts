/** What both lists of available players share (FAN-222): their inputs, and how a ranking is written. */
import type {
  AddBalances,
  LeagueCategory,
  OpenNight,
  PickupRanking,
  RankedPlayer,
  ScoringPool,
  WeekForecast,
} from "../../../shared/domain";
import { workedOutFact, type FactStatus } from "../report-section";
import type { OwnWeek } from "./report-actions-lineup";
import type { ActionsRead } from "./report-actions-reads";

/** The most rows each ranking returns; the whole pool would pass what an agent can read. */
export const RANKED_ROWS = 20;

/** What the rankings are worked out from. */
export interface PickupInputs {
  readonly read: ActionsRead;
  readonly categories: readonly LeagueCategory[];
  readonly punts: ReadonlySet<string>;
  /** The user's team over the days left. */
  readonly own: OwnWeek;
  /** Each date from today with the slots left open; null when that can't be told. */
  readonly nights: readonly OpenNight[] | null;
  /** Where each category is heading; null in a week without an opponent. */
  readonly forecast: WeekForecast | null;
  /** The user's adds left. */
  readonly balances: AddBalances;
  readonly scales: Scales;
}

/** The scales of both periods, each measured on the rostered players over that period. */
export interface Scales {
  readonly season: ScoringPool;
  readonly last14: ScoringPool;
}

/** How many players have no rank, by reason. */
export function unrankedCounts(
  unranked: readonly { readonly reason: string }[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { reason } of unranked) {
    counts[reason] = (counts[reason] ?? 0) + 1;
  }
  return counts;
}

/** A ranking's best rows with what it counted and how many players it left out, and why. */
export function rankingOut<Row extends RankedPlayer>(
  ranking: PickupRanking<Row>,
  fact: { readonly name: string; readonly status: FactStatus },
  rowOut: (row: Row) => object
) {
  return {
    countedCategories: ranking.countedCategories,
    unscoredCategories: ranking.unscoredCategories,
    playersRanked: ranking.ranked.length,
    playersUnranked: unrankedCounts(ranking.unranked),
    players: ranking.ranked.slice(0, RANKED_ROWS).map((row) =>
      workedOutFact(`${row.playerKey}.${fact.name}`, fact.status, {
        rank: row.rank,
        score: row.score,
        ...rowOut(row),
        categoryScores: row.categoryScores,
      })
    ),
  };
}
