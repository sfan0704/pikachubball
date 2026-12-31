import { ForbiddenError } from "../../shared/api/errors";
import type { StatPeriod } from "../../shared/api/daily-stats";
import { datesFrom } from "../../shared/domain/nba-date";
import type {
  DailyStatsSource,
  PlayerPoolQuery,
  TransactionQuery,
} from "../fantasy/daily-stats-source";
import type { OwnerScopedStorage } from "../storage/yahoo-token-storage";
import type { Clock } from "../utils/clock";

/** What every daily-stats use case needs: the user's leagues, the source and the clock. */
export interface DailyStatsAccess {
  readonly storage: Pick<OwnerScopedStorage, "ownsLeague">;
  readonly source: DailyStatsSource;
  readonly clock: Clock;
}

/** Reads one dataset for a league the user has, stamped with when it was read. */
async function readInLeague<T extends object>(
  { storage, source, clock }: DailyStatsAccess,
  leagueKey: string,
  read: (source: DailyStatsSource) => Promise<T>
): Promise<T & { fetchedAt: string }> {
  if (!(await storage.ownsLeague(leagueKey))) {
    throw new ForbiddenError("League not available to this account");
  }
  const data = await read(source);
  return { ...data, fetchedAt: new Date(clock.now()).toISOString() };
}

/** D2: one team's roster and lines on a date. */
export function getTeamDay(access: DailyStatsAccess, key: string, team: string, date: string) {
  return readInLeague(access, key, (source) => source.getTeamDay(key, team, date));
}

/**
 * D2 for each date from `from` to `to`, read in parallel in one request so the
 * Week view pays the sign-in and storage checks once per team, not once a day.
 * Any failed date fails the whole range.
 */
export function getTeamDays(
  access: DailyStatsAccess,
  key: string,
  team: string,
  { from, to }: { from: string; to: string }
) {
  return readInLeague(access, key, async (source) => ({
    days: await Promise.all(datesFrom(from, to).map((date) => source.getTeamDay(key, team, date))),
  }));
}

/** D3: the listed players' game logs. */
export function getGameLogs(access: DailyStatsAccess, key: string, players: readonly string[]) {
  return readInLeague(access, key, (source) => source.getGameLogs(key, players));
}

/** D3 for every player rostered in the league now. */
export function getRosteredGameLogs(access: DailyStatsAccess, key: string) {
  return readInLeague(access, key, (source) => source.getRosteredGameLogs(key));
}

/** D4: the listed players' totals for a period. */
export function getPlayerStats(
  access: DailyStatsAccess,
  key: string,
  period: StatPeriod,
  players: readonly string[]
) {
  return readInLeague(access, key, (source) => source.getPlayerStats(key, period, players));
}

/** D11: the listed players' fouls and starts on a date. */
export function getFoulsAndStarts(
  access: DailyStatsAccess,
  key: string,
  date: string,
  players: readonly string[]
) {
  return readInLeague(access, key, (source) => source.getFoulsAndStarts(key, date, players));
}

/** D5: one page of the league's player pool. */
export function listPlayers(access: DailyStatsAccess, key: string, query: PlayerPoolQuery) {
  return readInLeague(access, key, (source) => source.listPlayers(key, query));
}

/** D6: every NBA team's games from yesterday (US Eastern) on, or from `from` as far back as Yahoo's game logs reach. */
export function getSchedule(access: DailyStatsAccess, key: string, from?: string) {
  return readInLeague(access, key, (source) => source.getSchedule(key, from));
}

/** D7: one team's moves. */
export function getTransactions(access: DailyStatsAccess, key: string, team: string) {
  return readInLeague(access, key, (source) => source.getTransactions(key, team));
}

/** D7 a page at a time: the whole league's moves or one team's, with names. */
export function getTransactionPage(access: DailyStatsAccess, key: string, query: TransactionQuery) {
  return readInLeague(access, key, (source) => source.getTransactionPage(key, query));
}

/** D7 pending: the user's own team's waiver claims and pending trades. */
export function getPendingMoves(access: DailyStatsAccess, key: string, team: string) {
  return readInLeague(access, key, (source) => source.getPendingMoves(key, team));
}

/** D8: the league's draft results. */
export function getDraft(access: DailyStatsAccess, key: string) {
  return readInLeague(access, key, (source) => source.getDraft(key));
}

/** Each listed player's name, read in calls of 25. */
export function getPlayerNames(access: DailyStatsAccess, key: string, players: readonly string[]) {
  return readInLeague(access, key, (source) => source.getPlayerNames(key, players));
}

/** D12: the share of all Yahoo leagues that roster each listed player. */
export function getRosteredPercents(
  access: DailyStatsAccess,
  key: string,
  players: readonly string[]
) {
  return readInLeague(access, key, (source) => source.getRosteredPercents(key, players));
}

/** D10: the season's scoring weeks. */
export function getWeeks(access: DailyStatsAccess, key: string) {
  return readInLeague(access, key, (source) => source.getWeeks(key));
}
