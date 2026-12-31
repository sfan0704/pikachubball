import { NotFoundError } from "../../../shared/api/errors";
import type { StatPeriod } from "../../../shared/api/daily-stats";
import { addDays, nbaDateOf } from "../../../shared/domain";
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
  Transactions,
  Weeks,
} from "../daily-stats-source";
import {
  FIXTURE_NBA_TEAMS,
  LOG_DAYS_AHEAD,
  LOG_DAYS_BACK,
  fixtureGame,
  fixtureGames,
} from "./fixture-games";
import { foulsAndStartOn, lineOn, minutesIn, periodTotals } from "./fixture-lines";
import {
  ADDED_SLOT,
  FIXTURE_TEAM_COUNT,
  ROSTER_SIZE,
  allPlayers,
  droppedPlayer,
  rosterPlayer,
  slotOn,
  swapDate,
  type FixturePlayer,
} from "./fixture-players";
import {
  leagueMoves,
  pendingMoves,
  playerPage,
  rosteredPercent,
  scoringWeeks,
  snakeDraft,
  teamMoves,
} from "./fixture-league-data";

function gameOf(league: string): string {
  return league.slice(0, league.indexOf("."));
}

/** The team's number, or NOT_FOUND when the fixture league has no such team. */
function teamNumber(teamKey: string): number {
  const team = Number(teamKey.slice(teamKey.lastIndexOf(".") + 1));
  if (!Number.isInteger(team) || team < 1 || team > FIXTURE_TEAM_COUNT) {
    throw new NotFoundError("Team");
  }
  return team;
}

/**
 * A deterministic league-week for local development, CI and the review
 * environment, served in place of Yahoo until the Yahoo source is wired. It is
 * built only where the Yahoo stand-in is in use; production never gets it.
 * Dates follow the clock, so "today" always has a live, a final and a
 * not-started game, and the week around it is complete.
 */
export class FixtureDailyStatsSource implements DailyStatsSource {
  constructor(private readonly clock: { now(): number }) {}

  private today(): string {
    return nbaDateOf(this.clock.now());
  }

  /** Every listed player, or NOT_FOUND when the league has no such player. */
  private players(league: string, playerKeys: readonly string[]): FixturePlayer[] {
    const pool = new Map(allPlayers(gameOf(league)).map((p) => [p.player.playerKey, p]));
    return playerKeys.map((key) => {
      const player = pool.get(key);
      if (!player) {
        throw new NotFoundError("Player");
      }
      return player;
    });
  }

  async getTeamDay(leagueKey: string, teamKey: string, date: string): Promise<TeamDay> {
    const team = teamNumber(teamKey);
    const today = this.today();
    const swapped = date >= swapDate(today);
    const players = Array.from({ length: ROSTER_SIZE }, (_, index) => {
      const slot = index + 1;
      const player =
        slot === ADDED_SLOT && !swapped
          ? droppedPlayer(gameOf(leagueKey), team)
          : rosterPlayer(gameOf(leagueKey), team, slot);
      const game = fixtureGame(player.player.nbaTeam, date, today);
      return {
        player: player.player,
        ...slotOn(slot, date, today),
        line: lineOn(player, date, game, today),
      };
    });
    return { teamKey, date, players };
  }

  async getGameLogs(leagueKey: string, playerKeys: readonly string[]): Promise<GameLogs> {
    const today = this.today();
    const [from, to] = [addDays(today, -LOG_DAYS_BACK), addDays(today, LOG_DAYS_AHEAD)];
    return {
      players: this.players(leagueKey, playerKeys).map((player) => ({
        playerKey: player.player.playerKey,
        nbaTeam: player.player.nbaTeam,
        games: fixtureGames(player.player.nbaTeam, from, to, today).map((game) => ({
          ...game,
          minutes: minutesIn(player, game, today),
          line: lineOn(player, game.date, game, today),
        })),
      })),
    };
  }

  /** Every fixture team's roster now, with names and game logs. */
  async getRosteredGameLogs(leagueKey: string): Promise<RosteredGameLogs> {
    const game = gameOf(leagueKey);
    const rostered = Array.from({ length: FIXTURE_TEAM_COUNT }, (_, index) => index + 1).flatMap(
      (team) =>
        Array.from({ length: ROSTER_SIZE }, (_, index) => rosterPlayer(game, team, index + 1))
    );
    const logs = await this.getGameLogs(
      leagueKey,
      rostered.map(({ player }) => player.playerKey)
    );
    return {
      players: logs.players.map((log, index) => ({ ...log, name: rostered[index].player.name })),
      complete: true,
    };
  }

  async getPlayerStats(
    leagueKey: string,
    period: StatPeriod,
    playerKeys: readonly string[]
  ): Promise<PlayerStats> {
    return {
      period,
      players: this.players(leagueKey, playerKeys).map((player) => ({
        playerKey: player.player.playerKey,
        ...periodTotals(player, period),
      })),
    };
  }

  async getFoulsAndStarts(
    leagueKey: string,
    date: string,
    playerKeys: readonly string[]
  ): Promise<FoulsAndStarts> {
    const today = this.today();
    return {
      date,
      players: this.players(leagueKey, playerKeys).map((player) => {
        const game = fixtureGame(player.player.nbaTeam, date, today);
        return {
          playerKey: player.player.playerKey,
          ...foulsAndStartOn(player, lineOn(player, date, game, today)),
        };
      }),
    };
  }

  async listPlayers(leagueKey: string, query: PlayerPoolQuery): Promise<PlayerPage> {
    return playerPage(leagueKey, query, this.today());
  }

  async getSchedule(_leagueKey: string, from?: string): Promise<Schedule> {
    const today = this.today();
    const logStart = addDays(today, -LOG_DAYS_BACK);
    // Like Yahoo's, the fixture's game logs reach back only so far.
    const first = from === undefined ? addDays(today, -1) : from > logStart ? from : logStart;
    return {
      teams: FIXTURE_NBA_TEAMS.map((nbaTeam) => ({
        nbaTeam,
        games: fixtureGames(nbaTeam, first, addDays(today, LOG_DAYS_AHEAD), today),
      })),
    };
  }

  async getTransactions(leagueKey: string, teamKey: string): Promise<Transactions> {
    return teamMoves(leagueKey, teamNumber(teamKey), this.today());
  }

  async getTransactionPage(leagueKey: string, query: TransactionQuery): Promise<TransactionPage> {
    if (query.teamKey !== null) {
      teamNumber(query.teamKey);
    }
    return leagueMoves(leagueKey, query, this.today());
  }

  async getPendingMoves(leagueKey: string, teamKey: string): Promise<PendingMoves> {
    return pendingMoves(leagueKey, teamNumber(teamKey), this.today());
  }

  async getDraft(leagueKey: string): Promise<Draft> {
    return snakeDraft(leagueKey);
  }

  async getPlayerNames(leagueKey: string, playerKeys: readonly string[]): Promise<PlayerNames> {
    return {
      players: this.players(leagueKey, playerKeys).map(({ player }) => ({
        playerKey: player.playerKey,
        name: player.name,
      })),
    };
  }

  async getRosteredPercents(
    leagueKey: string,
    playerKeys: readonly string[]
  ): Promise<RosteredPercents> {
    return {
      players: this.players(leagueKey, playerKeys).map(({ player, number }) => ({
        playerKey: player.playerKey,
        percent: rosteredPercent(number),
      })),
    };
  }

  async getWeeks(): Promise<Weeks> {
    return scoringWeeks(this.today());
  }
}
