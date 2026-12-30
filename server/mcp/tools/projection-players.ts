import type { NbaGame } from "../../../shared/api/daily-stats-values";
import { ValidationError } from "../../../shared/api/errors";
import {
  getGameLogs,
  getPlayerNames,
  getTeamDay,
  type DailyStatsAccess,
} from "../../services/daily-stats-service";
import type { AskedPlayer } from "../../services/projections-service";
import { gamesOn, rosterKeys } from "./team-day-players";

/** The players a projection tool asks about, their roster slot when read from a roster, and their game today. */
export interface PlayersToday {
  readonly fetchedAt: readonly string[];
  readonly players: readonly (AskedPlayer & { selectedPosition?: string; starting?: boolean })[];
  readonly games: ReadonlyMap<string, NbaGame | null>;
}

/** A team's roster today, with each player's slot and game. */
export async function rosterToday(
  access: DailyStatsAccess,
  leagueKey: string,
  teamKey: string,
  today: string
): Promise<PlayersToday> {
  const day = await getTeamDay(access, leagueKey, teamKey, today);
  const games = await gamesOn(access, leagueKey, rosterKeys([day]), today);
  return {
    fetchedAt: [day.fetchedAt, ...games.fetchedAt],
    players: day.players.map(({ player, slot, isStartingSlot }) => ({
      playerKey: player.playerKey,
      name: player.name,
      nbaTeam: player.nbaTeam,
      selectedPosition: slot,
      starting: isStartingSlot,
    })),
    games: games.byPlayer,
  };
}

/** The listed players' names, NBA teams and games today: one names call and one game-log call. */
export async function listedPlayersToday(
  access: DailyStatsAccess,
  leagueKey: string,
  playerKeys: readonly string[],
  today: string
): Promise<PlayersToday> {
  const gameKey = leagueKey.slice(0, leagueKey.indexOf("."));
  const foreign = playerKeys.find((key) => !key.startsWith(`${gameKey}.p.`));
  if (foreign !== undefined) {
    throw new ValidationError(
      `playerKeys must be players of this league's season (${gameKey}.p.…)`
    );
  }
  const keys = [...new Set(playerKeys)];
  const [names, logs] = await Promise.all([
    getPlayerNames(access, leagueKey, keys),
    getGameLogs(access, leagueKey, keys),
  ]);
  const teams = new Map(logs.players.map((entry) => [entry.playerKey, entry.nbaTeam]));
  return {
    fetchedAt: [names.fetchedAt, logs.fetchedAt],
    players: names.players.map(({ playerKey, name }) => ({
      playerKey,
      name,
      nbaTeam: teams.get(playerKey) ?? "",
    })),
    games: new Map(
      logs.players.map((entry) => [
        entry.playerKey,
        entry.games.find((game) => game.date === today) ?? null,
      ])
    ),
  };
}
