import { z } from "zod";
import { statPeriodSchema } from "../../shared/api/daily-stats";
import {
  lastDays,
  minutesPerGame,
  perGameAverages,
  totalsFromGames,
  type LeagueCategory,
  type PeriodTotals,
} from "../../shared/domain";
import {
  getGameLogs,
  getPlayerStats,
  type DailyStatsAccess,
} from "../services/daily-stats-service";
import { categoryValues, type AgentValue } from "./tool-values";

/**
 * The periods agent tools give totals for: Yahoo's own, plus the last 14 days,
 * which Yahoo has no period for and is summed from the game log instead.
 */
export const agentPeriodSchema = z.enum([...statPeriodSchema.options, "last14"]);

export type AgentPeriod = z.infer<typeof agentPeriodSchema>;

/** Each player's totals for the period, by player key, and when they were read. */
export interface PeriodTotalsRead {
  readonly fetchedAt: string;
  readonly byPlayer: ReadonlyMap<string, PeriodTotals>;
}

/**
 * The listed players' totals over a period: Yahoo's totals for season, last 7
 * and last 30; the last 14 days (ending yesterday, like Yahoo's) summed from
 * each player's game log, which reaches back about two months.
 */
export async function readPeriodTotals(
  access: DailyStatsAccess,
  leagueKey: string,
  { period, today }: { period: AgentPeriod; today: string },
  playerKeys: readonly string[]
): Promise<PeriodTotalsRead> {
  if (period !== "last14") {
    const stats = await getPlayerStats(access, leagueKey, period, playerKeys);
    return {
      fetchedAt: stats.fetchedAt,
      byPlayer: new Map(stats.players.map(({ playerKey, ...totals }) => [playerKey, totals])),
    };
  }
  const logs = await getGameLogs(access, leagueKey, playerKeys);
  const dates = lastDays(today, 14);
  return {
    fetchedAt: logs.fetchedAt,
    byPlayer: new Map(
      logs.players.map((log) => [log.playerKey, totalsFromGames(log.games, dates)])
    ),
  };
}

/**
 * The dates a period covers, for a result to say: last14 is Pikachu's own sum,
 * so its dates are known; Yahoo sends no dates with its own periods, so those are null.
 */
export function periodDates(
  period: AgentPeriod,
  today: string
): { from: string; to: string } | null {
  return period === "last14" ? lastDays(today, 14) : null;
}

/** A player's games, minutes per game and category averages over a period, as the report and trade tools show them. */
export function averagesOut(period: PeriodTotals, categories: readonly LeagueCategory[]) {
  return {
    gamesPlayed: period.gamesPlayed,
    minutesPerGame: minutesPerGame(period),
    averages: categoryValues(perGameAverages(period, categories), categories),
  };
}

/** Minutes per game played as a tool value: null with did-not-play for no games, unavailable when unknown. */
export function minutesPerGameValue(totals: PeriodTotals | undefined): AgentValue {
  if (totals?.gamesPlayed === 0) {
    return { value: null, reason: "did-not-play" };
  }
  const minutes = totals === undefined ? null : minutesPerGame(totals);
  return minutes === null ? { value: null, reason: "unavailable" } : { value: minutes };
}
