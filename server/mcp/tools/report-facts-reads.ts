/**
 * Yahoo's fouls and starts for the report's rules: on the date of each
 * player's game, and on the date of their previous one, which a role change
 * compares with.
 */
import { previousGame, type ReportGame } from "../../../shared/domain";
import { getFoulsAndStarts, type DailyStatsAccess } from "../../services/daily-stats-service";

/** A player with their whole log, and the date of the game being judged. */
export interface JudgedGame {
  readonly playerKey: string;
  readonly log: readonly ReportGame[];
  readonly date: string;
}

/**
 * One read per date, naming only the players it is needed for. The reads are
 * returned unsettled, because the sections differ in what a failed one costs.
 */
export function foulsAndStartsReads(
  access: DailyStatsAccess,
  leagueKey: string,
  games: readonly JudgedGame[]
) {
  const keysByDate = new Map<string, string[]>();
  for (const { playerKey, log, date } of games) {
    const previous = previousGame(log, date)?.date;
    for (const day of previous === undefined ? [date] : [date, previous]) {
      keysByDate.set(day, [...(keysByDate.get(day) ?? []), playerKey]);
    }
  }
  return [...keysByDate].map(([day, keys]) => getFoulsAndStarts(access, leagueKey, day, keys));
}
