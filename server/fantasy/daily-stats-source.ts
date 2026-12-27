import type {
  DraftResponse,
  GameLogsResponse,
  PlayerListQuery,
  PlayerListResponse,
  PlayerStatsResponse,
  ScheduleResponse,
  StatPeriod,
  TeamDayResponse,
  TransactionsResponse,
  WeeksResponse,
} from "../../shared/api/daily-stats";

/** A dataset as the source returns it; the service stamps the fetch time. */
type Dataset<T extends { fetchedAt: string }> = Omit<T, "fetchedAt">;

/** D2: one team's roster on a date, with each player's slot and line. */
export type TeamDay = Dataset<TeamDayResponse>;
/** D3: each listed player's team games, with the player's minutes and line. */
export type GameLogs = Dataset<GameLogsResponse>;
/** D4: each listed player's totals for a period. */
export type PlayerStats = Dataset<PlayerStatsResponse>;
/** D5: one page of the league's player pool. */
export type PlayerPage = Dataset<PlayerListResponse>;
/** D6: every NBA team's games from yesterday (US Eastern) to about 8 days ahead. */
export type Schedule = Dataset<ScheduleResponse>;
/** D7: one team's successful moves, newest first. */
export type Transactions = Dataset<TransactionsResponse>;
/** Where a player went from or to in a move, with the team's name as Yahoo gave it. */
export type NamedPlace =
  | { readonly kind: "freeAgents" }
  | { readonly kind: "waivers" }
  | { readonly kind: "team"; readonly teamKey: string; readonly teamName: string };

/** One successful move as agents read it: D7's move with each player's and team's name. */
export interface NamedTransaction extends Omit<Transactions["transactions"][number], "players"> {
  readonly players: readonly {
    readonly playerKey: string;
    readonly name: string;
    readonly move: "add" | "drop" | "trade";
    readonly from: NamedPlace;
    readonly to: NamedPlace;
  }[];
}

/**
 * Which kinds of move a D7 page holds: every add, drop, add/drop and trade;
 * only adds, drops and add/drops; or only trades.
 */
export type TransactionTypes = "all" | "addsAndDrops" | "trades";

/** Which D7 page to read: the whole league's feed or one team's, of some kinds of move, from a position. */
export interface TransactionQuery {
  /** One team's moves; null for the whole league. */
  readonly teamKey: string | null;
  /** Pages of different types count from different feeds, so a position belongs to its types. */
  readonly types: TransactionTypes;
  /** How many of the newest moves come before the page (a multiple of the page size). */
  readonly start: number;
}

/** D7 as one page of up to `TRANSACTION_PAGE_SIZE` moves from `start`, newest first. */
export interface TransactionPage {
  readonly start: number;
  /** Where the next, older page starts; null when Yahoo has no older moves. */
  readonly nextStart: number | null;
  /** The successful moves of the page; vetoed and pending ones are left out. */
  readonly transactions: readonly NamedTransaction[];
}

/** Moves per D7 page. */
export const TRANSACTION_PAGE_SIZE = 25;

/** D8: the league's draft results. */
export type Draft = Dataset<DraftResponse>;
/** D10: the season's scoring weeks. */
export type Weeks = Dataset<WeeksResponse>;

/** Each listed player's name, in the order asked. */
export interface PlayerNames {
  readonly players: readonly { readonly playerKey: string; readonly name: string }[];
}

/**
 * The only way the app reads daily stats: one method per dataset in the
 * retrieval plan, each returning validated domain data. Callers have already
 * checked the league is the user's and that every key belongs to it; a team or
 * player the league doesn't have is NOT_FOUND.
 */
export interface DailyStatsSource {
  getTeamDay(leagueKey: string, teamKey: string, date: string): Promise<TeamDay>;
  getGameLogs(leagueKey: string, playerKeys: readonly string[]): Promise<GameLogs>;
  getPlayerStats(
    leagueKey: string,
    period: StatPeriod,
    playerKeys: readonly string[]
  ): Promise<PlayerStats>;
  listPlayers(leagueKey: string, query: PlayerListQuery): Promise<PlayerPage>;
  getSchedule(leagueKey: string): Promise<Schedule>;
  getTransactions(leagueKey: string, teamKey: string): Promise<Transactions>;
  getTransactionPage(leagueKey: string, query: TransactionQuery): Promise<TransactionPage>;
  getDraft(leagueKey: string): Promise<Draft>;
  getPlayerNames(leagueKey: string, playerKeys: readonly string[]): Promise<PlayerNames>;
  getWeeks(leagueKey: string): Promise<Weeks>;
}
