import type { RosteredGameLogs } from "../daily-stats-source";
import type { DailyStatsRequests } from "./daily-stats-requests";
import { PLAYER_KEYS_PER_CALL } from "./daily-stats-requests";
import { parseGameLogPlayers } from "./game-log-parser";
import { parsePlayerNames } from "./player-names-parser";
import { rosteredPlayersPage } from "./schedule-reader";

/** Pages read at most: 12 pages of 25 cover 300 rostered players, a 20-team league of 15. */
export const MAX_ROSTERED_PAGES = 12;

/**
 * Every player rostered in the league now, with name, NBA team and game log:
 * the `status=T` pages D6 reads, page by page until one comes back short.
 * `complete` is false when the cap stopped the read first.
 * Each page is one Yahoo call that carries names and game logs together. A
 * page that adds no new player also ends the read, so a feed that repeats
 * itself can't run to the cap.
 */
export async function readRosteredGameLogs(
  requests: DailyStatsRequests,
  leagueKey: string
): Promise<RosteredGameLogs> {
  const players = new Map<string, RosteredGameLogs["players"][number]>();
  for (let page = 0; page < MAX_ROSTERED_PAGES; page += 1) {
    const body = await requests.get(
      "rostered game logs",
      rosteredPlayersPage(leagueKey, page * PLAYER_KEYS_PER_CALL)
    );
    const logs = parseGameLogPlayers(body);
    const names = new Map(parsePlayerNames(body).map((p) => [p.playerKey, p.name]));
    const known = players.size;
    for (const log of logs) {
      const name = names.get(log.playerKey);
      if (name === undefined) {
        throw new Error("A rostered players page has a game log without a name");
      }
      players.set(log.playerKey, { ...log, name });
    }
    if (logs.length < PLAYER_KEYS_PER_CALL || players.size === known) {
      return { players: [...players.values()], complete: true };
    }
  }
  return { players: [...players.values()], complete: false };
}
