import { NotFoundError, ValidationError } from "../../shared/api/errors";
import type { StatPeriod } from "../../shared/api/daily-stats";
import type {
  DailyStatsSource,
  Draft,
  FoulsAndStarts,
  GameLogs,
  PendingMoves,
  PlayerNames,
  PlayerPage,
  PlayerPoolQuery,
  PlayerStats,
  RosteredPercents,
  RosteredGameLogs,
  Schedule,
  TeamDay,
  TransactionPage,
  TransactionQuery,
  TransactionTypes,
  Transactions,
  Weeks,
} from "./daily-stats-source";
import { TRANSACTION_PAGE_SIZE } from "./daily-stats-source";
import type { DailyStatsRequests } from "./yahoo/daily-stats-requests";
import { parseDraft } from "./yahoo/draft-parser";
import { parseTransactionPage, parseTransactions } from "./yahoo/transactions-parser";
import { parsePendingMoves } from "./yahoo/pending-moves-parser";
import { readFoulsAndStarts } from "./yahoo/fouls-and-starts";
import { parseGameLogPlayers } from "./yahoo/game-log-parser";
import { parsePlayerPage, playerListPath } from "./yahoo/player-list-parser";
import { parsePlayerNames } from "./yahoo/player-names-parser";
import { parseRosteredPercents } from "./yahoo/rostered-percent-parser";
import { readPlayerPeriodTotals } from "./yahoo/player-period-totals";
import { readRosteredGameLogs } from "./yahoo/rostered-game-logs";
import { readSchedule } from "./yahoo/schedule-reader";
import { checkDate, checkLeagueKey, checkPlayerKeys, checkTeamKey } from "./yahoo/daily-stats-keys";
import { parseTeamDay } from "./yahoo/team-day-parser";
import { parseWeeks } from "./yahoo/weeks-parser";

/*
 * Yahoo's transaction-type filter for each kind of page. Recorded feeds show
 * `types=add,drop` keeps add/drops and leaves out trades and commissioner
 * moves; `add` alone is never sent, since no recording shows where Yahoo files
 * an add/drop under it.
 */
const YAHOO_TRANSACTION_TYPES: Readonly<Record<TransactionTypes, string>> = {
  all: "add,drop,trade",
  addsAndDrops: "add,drop",
  trades: "trade",
};

/** One row per player asked for, in that order; Yahoo leaving one out is an error, not a gap. */
function inOrderAsked<Row extends { readonly playerKey: string }>(
  keys: readonly string[],
  rows: readonly Row[]
): Row[] {
  const byKey = new Map(rows.map((row) => [row.playerKey, row]));
  return keys.map((key) => {
    const row = byKey.get(key);
    if (row === undefined) {
      throw new NotFoundError("Player");
    }
    return row;
  });
}

/**
 * The daily-stats source that reads Yahoo live through one request's calls.
 * Every method checks its keys before any call. Production shows each screen
 * through the feature list once its datasets are connected (FAN-116, FAN-119).
 */
export class YahooDailyStatsSource implements DailyStatsSource {
  constructor(private readonly requests: DailyStatsRequests) {}

  async getTeamDay(leagueKey: string, teamKey: string, date: string): Promise<TeamDay> {
    checkTeamKey(leagueKey, teamKey);
    checkDate(date);
    const body = await this.requests.get(
      "team day",
      `/team/${teamKey}/roster;date=${date}/players/stats;type=date;date=${date}`
    );
    return parseTeamDay(body, teamKey, date);
  }

  /** D3: one `out=game_log` call per 25 players; every listed player must come back. */
  async getGameLogs(leagueKey: string, playerKeys: readonly string[]): Promise<GameLogs> {
    const keys = checkPlayerKeys(leagueKey, playerKeys);
    const bodies = await this.requests.getForPlayers(
      "game logs",
      keys,
      (chunk) => `/league/${leagueKey}/players;player_keys=${chunk.join(",")};out=game_log`
    );
    const byKey = new Map(bodies.flatMap(parseGameLogPlayers).map((p) => [p.playerKey, p]));
    return {
      players: keys.map((key) => {
        const player = byKey.get(key);
        if (player === undefined) {
          throw new NotFoundError("Player game log");
        }
        return player;
      }),
    };
  }

  async getPlayerStats(
    leagueKey: string,
    period: StatPeriod,
    playerKeys: readonly string[]
  ): Promise<PlayerStats> {
    return readPlayerPeriodTotals(this.requests, period, checkPlayerKeys(leagueKey, playerKeys));
  }

  async getFoulsAndStarts(
    leagueKey: string,
    date: string,
    playerKeys: readonly string[]
  ): Promise<FoulsAndStarts> {
    const keys = checkPlayerKeys(leagueKey, playerKeys);
    return readFoulsAndStarts(this.requests, checkDate(date), keys);
  }

  /** D5: one call per page of 25. */
  async listPlayers(leagueKey: string, query: PlayerPoolQuery): Promise<PlayerPage> {
    checkLeagueKey(leagueKey);
    const body = await this.requests.get("playerList", playerListPath(leagueKey, query));
    return parsePlayerPage(body, query);
  }

  /** D6: rostered players' game logs, page by page until every NBA team is covered. */
  async getSchedule(leagueKey: string, from?: string): Promise<Schedule> {
    return readSchedule(this.requests, checkLeagueKey(leagueKey), from);
  }

  /** D3 for every rostered player, from D6's pages, with names. */
  async getRosteredGameLogs(leagueKey: string): Promise<RosteredGameLogs> {
    return readRosteredGameLogs(this.requests, checkLeagueKey(leagueKey));
  }

  async getTransactions(leagueKey: string, teamKey: string): Promise<Transactions> {
    checkTeamKey(leagueKey, teamKey);
    const path = `/league/${leagueKey}/transactions;types=add,drop,trade;team_key=${teamKey}`;
    return parseTransactions(await this.requests.get("transactions", path), teamKey);
  }

  /**
   * D7 page by page in one call. Yahoo documents `count` but not `start` for
   * transactions, so the call asks for the newest moves up to the page's end
   * and keeps the page's part; a feed that ignores the count still pages right.
   */
  async getTransactionPage(leagueKey: string, query: TransactionQuery): Promise<TransactionPage> {
    checkLeagueKey(leagueKey);
    if (
      !Number.isInteger(query.start) ||
      query.start < 0 ||
      query.start % TRANSACTION_PAGE_SIZE !== 0
    ) {
      throw new ValidationError("A transactions page starts at a multiple of 25");
    }
    const team =
      query.teamKey === null ? "" : `;team_key=${checkTeamKey(leagueKey, query.teamKey)}`;
    const count = query.start + TRANSACTION_PAGE_SIZE;
    const types = YAHOO_TRANSACTION_TYPES[query.types];
    const path = `/league/${leagueKey}/transactions;types=${types}${team};count=${count}`;
    return parseTransactionPage(await this.requests.get("transactions", path), {
      teamKey: query.teamKey,
      start: query.start,
      size: TRANSACTION_PAGE_SIZE,
    });
  }

  /** D7 pending, one call: Yahoo lists waiver claims and pending trades for the user's own team only. */
  async getPendingMoves(leagueKey: string, teamKey: string): Promise<PendingMoves> {
    checkTeamKey(leagueKey, teamKey);
    const path = `/league/${leagueKey}/transactions;types=waiver,pending_trade;team_key=${teamKey}`;
    return parsePendingMoves(await this.requests.get("pending moves", path), teamKey);
  }

  async getDraft(leagueKey: string): Promise<Draft> {
    checkLeagueKey(leagueKey);
    return parseDraft(await this.requests.get("draft", `/league/${leagueKey}/draftresults`));
  }

  /** One call per 25 players; every listed player must come back. */
  async getPlayerNames(leagueKey: string, playerKeys: readonly string[]): Promise<PlayerNames> {
    const keys = checkPlayerKeys(leagueKey, playerKeys);
    const bodies = await this.requests.getForPlayers(
      "player names",
      keys,
      (chunk) => `/league/${leagueKey}/players;player_keys=${chunk.join(",")}`
    );
    return { players: inOrderAsked(keys, bodies.flatMap(parsePlayerNames)) };
  }

  /** D12: one call per 25 players; every listed player must come back. */
  async getRosteredPercents(
    leagueKey: string,
    playerKeys: readonly string[]
  ): Promise<RosteredPercents> {
    const keys = checkPlayerKeys(leagueKey, playerKeys);
    const bodies = await this.requests.getForPlayers(
      "rostered percent",
      keys,
      (chunk) => `/league/${leagueKey}/players;player_keys=${chunk.join(",")}/percent_owned`
    );
    return { players: inOrderAsked(keys, bodies.flatMap(parseRosteredPercents)) };
  }

  async getWeeks(leagueKey: string): Promise<Weeks> {
    const gameKey = checkLeagueKey(leagueKey).split(".")[0];
    return parseWeeks(await this.requests.get("weeks", `/game/${gameKey}/game_weeks`), gameKey);
  }
}
