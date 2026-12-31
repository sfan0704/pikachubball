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
import type { CountValue, StatValue } from "../../shared/domain";

/** A dataset as the source returns it; the service stamps the fetch time. */
type Dataset<T extends { fetchedAt: string }> = Omit<T, "fetchedAt">;

/** D2: one team's roster on a date, with each player's slot and line. */
export type TeamDay = Dataset<TeamDayResponse>;
/** D3: each listed player's team games, with the player's minutes and line. */
export type GameLogs = Dataset<GameLogsResponse>;
/** D3 for every player rostered in the league now, with each one's name. */
export interface RosteredGameLogs {
  readonly players: readonly (GameLogs["players"][number] & { readonly name: string })[];
  /** False when the read stopped at its page cap with more players left. */
  readonly complete: boolean;
}
/** D4: each listed player's totals for a period. */
export type PlayerStats = Dataset<PlayerStatsResponse>;
/**
 * D11: each listed player's personal fouls, whether they fouled out and
 * whether they started on one date, whatever the league scores.
 */
export interface FoulsAndStarts {
  /** US Eastern date, YYYY-MM-DD. */
  readonly date: string;
  readonly players: readonly {
    readonly playerKey: string;
    readonly fouls: CountValue;
    readonly fouledOut: StatValue<boolean>;
    readonly started: StatValue<boolean>;
  }[];
}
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

/** A player in a pending move, with the name Yahoo gave. */
export interface PendingPlayer {
  readonly playerKey: string;
  readonly name: string;
}

/** One of the team's waiver claims that hasn't processed yet. */
export interface WaiverClaim {
  readonly transactionKey: string;
  /** Yahoo's status for the claim, for example "pending". */
  readonly status: string;
  readonly add: PendingPlayer;
  /** The player the claim drops; null when it drops none. */
  readonly drop: PendingPlayer | null;
  /** Null when Yahoo sent no bid. */
  readonly faabBid: number | null;
  /** The claim's waiver priority; null when Yahoo sent none. */
  readonly priority: number | null;
  /** The date the claim processes (YYYY-MM-DD); null when Yahoo sent none. */
  readonly processesOn: string | null;
}

/** A trade with the team that hasn't gone through yet. */
export interface PendingTrade {
  readonly transactionKey: string;
  /** Yahoo's status: "proposed" (not yet answered), "accepted" (in review), or another of Yahoo's. */
  readonly status: string;
  /** When it was proposed (ISO UTC); null when Yahoo sent no time. */
  readonly proposedAt: string | null;
  readonly proposer: { readonly teamKey: string; readonly teamName: string };
  readonly receiver: { readonly teamKey: string; readonly teamName: string };
  /** Whether the signed-in user can accept or reject it now; null when Yahoo didn't say. */
  readonly userCanRespond: boolean | null;
  /** The proposer's note; null when Yahoo sent none. */
  readonly note: string | null;
  /** Every player in the trade, with the team keys they leave and join. */
  readonly players: readonly (PendingPlayer & { readonly from: string; readonly to: string })[];
}

/** The user's own team's waiver claims and pending trades; Yahoo shows no other team's. */
export interface PendingMoves {
  readonly teamKey: string;
  readonly waiverClaims: readonly WaiverClaim[];
  readonly trades: readonly PendingTrade[];
}

/** D8: the league's draft results. */
export type Draft = Dataset<DraftResponse>;
/** D10: the season's scoring weeks. */
export type Weeks = Dataset<WeeksResponse>;

/** Each listed player's name, in the order asked. */
export interface PlayerNames {
  readonly players: readonly { readonly playerKey: string; readonly name: string }[];
}

/** The share of all Yahoo leagues that roster each listed player, in the order asked. */
export interface RosteredPercents {
  readonly players: readonly {
    readonly playerKey: string;
    /** Null when Yahoo gives no number because it is under 1%; never 0. */
    readonly percent: number | null;
  }[];
}

/**
 * D5's query: the Players screen's, plus the period Yahoo ranks the pool by
 * (`sort_type`), which only agent tools ask for; season when not given.
 */
export type PlayerPoolQuery = PlayerListQuery & { readonly rankPeriod?: StatPeriod };

/**
 * The only way the app reads daily stats: one method per dataset in the
 * retrieval plan, each returning validated domain data. Callers have already
 * checked the league is the user's and that every key belongs to it; a team or
 * player the league doesn't have is NOT_FOUND.
 */
export interface DailyStatsSource {
  getTeamDay(leagueKey: string, teamKey: string, date: string): Promise<TeamDay>;
  getGameLogs(leagueKey: string, playerKeys: readonly string[]): Promise<GameLogs>;
  /** Every rostered player's name and game log, a page of 25 a call. */
  getRosteredGameLogs(leagueKey: string): Promise<RosteredGameLogs>;
  getPlayerStats(
    leagueKey: string,
    period: StatPeriod,
    playerKeys: readonly string[]
  ): Promise<PlayerStats>;
  /** D11: fouls and starts on a date, 25 players a call. */
  getFoulsAndStarts(
    leagueKey: string,
    date: string,
    playerKeys: readonly string[]
  ): Promise<FoulsAndStarts>;
  listPlayers(leagueKey: string, query: PlayerPoolQuery): Promise<PlayerPage>;
  /**
   * D6: every NBA team's games from yesterday (US Eastern) on, or from `from`
   * when given, as far back as Yahoo's game logs reach (about two months).
   */
  getSchedule(leagueKey: string, from?: string): Promise<Schedule>;
  getTransactions(leagueKey: string, teamKey: string): Promise<Transactions>;
  getTransactionPage(leagueKey: string, query: TransactionQuery): Promise<TransactionPage>;
  /** The user's own team's pending moves; Yahoo answers this for no other team. */
  getPendingMoves(leagueKey: string, teamKey: string): Promise<PendingMoves>;
  getDraft(leagueKey: string): Promise<Draft>;
  getPlayerNames(leagueKey: string, playerKeys: readonly string[]): Promise<PlayerNames>;
  getRosteredPercents(leagueKey: string, playerKeys: readonly string[]): Promise<RosteredPercents>;
  getWeeks(leagueKey: string): Promise<Weeks>;
}
