/**
 * Recent form from a player's game log: totals over the last days, worked out
 * game by game where Yahoo has no period of that length (FAN-185), and
 * minutes per game, which say more about a player's role than any category.
 */
import type { PeriodTotals } from "./daily-stats";
import type { GameState } from "./game-state";
import { addDays } from "./nba-date";
import { appearance, missingLine, statOf, sumLines, type StatLine } from "./stat-value";

/** Yahoo's minutes stat id; minutes are part of a line but never a category. */
export const MINUTES_STAT_ID = "2";

/** One game of a player's log, as recent form needs it. */
export interface LoggedGame {
  /** US Eastern date, YYYY-MM-DD. */
  readonly date: string;
  readonly state: { readonly kind: GameState["kind"] };
  readonly line: StatLine;
}

/** The dates a "last N days" period covers: N dates ending yesterday, as Yahoo's last 7 and last 30 do. */
export function lastDays(today: string, days: number): { from: string; to: string } {
  return { from: addDays(today, -days), to: addDays(today, -1) };
}

/**
 * A player's totals over the dates from `from` to `to`, both included, from
 * their game log: the finished games they played (any stat measured) and
 * each stat summed over them. Games sat out don't count as played, as in
 * Yahoo's GP; a game still live (a late tip-off yesterday) isn't counted
 * until it is final. With none played the line is "did not play", never zeros.
 */
export function totalsFromGames(
  games: readonly LoggedGame[],
  { from, to }: { from: string; to: string }
): PeriodTotals {
  const played = games.filter(
    (game) =>
      from <= game.date &&
      game.date <= to &&
      game.state.kind === "final" &&
      appearance(game.line) === "played"
  );
  return played.length === 0
    ? { gamesPlayed: 0, line: missingLine("didNotPlay") }
    : { gamesPlayed: played.length, line: sumLines(played.map((game) => game.line)) };
}

/** One stat per game played over a period; null when no game was played or the stat is unknown. */
export function statPerGame({ gamesPlayed, line }: PeriodTotals, statId: string): number | null {
  const total = statOf(line, statId);
  return gamesPlayed === 0 || total.kind !== "value" ? null : total.value / gamesPlayed;
}

/** Minutes per game played over a period; null when no game was played or the minutes are unknown. */
export function minutesPerGame(period: PeriodTotals): number | null {
  return statPerGame(period, MINUTES_STAT_ID);
}
