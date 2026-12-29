/**
 * What a projection is judged against: the plain averages anyone could have
 * used before a game (FAN-196). Each baseline uses only games before the
 * predicted one, so it never knows the result it is compared with.
 */
import type { PeriodTotals } from "./daily-stats";
import type { LoggedGame } from "./recent-form";
import {
  appearance,
  measured,
  missing,
  statOf,
  sumLines,
  type CountValue,
  type StatLine,
} from "./stat-value";

/** How many of a player's most recent games the short baseline averages. */
export const RECENT_GAMES = 10;

/**
 * How far below zero a subtracted total may fall before the two reads are
 * called inconsistent: Yahoo's season minutes are a whole number, while the
 * game log's are to the second.
 */
const ROUNDING_SLACK = 1;

/** A player's two baselines before one game; null when it can't be known. */
export interface Baselines {
  /** Season totals up to the day before the game. */
  readonly seasonToDate: PeriodTotals | null;
  /** The last 10 games played before the game (fewer when the log has fewer). */
  readonly recent: PeriodTotals | null;
}

function playedGame(game: LoggedGame): boolean {
  return game.state.kind !== "scheduled" && appearance(game.line) === "played";
}

/** A stat's total less a part; a stat the part doesn't measure leaves it unknown. */
function difference(total: CountValue, part: CountValue): CountValue | null {
  if (total.kind !== "value" || part.kind !== "value") {
    return missing("unavailable");
  }
  const left = total.value - part.value;
  if (left < -ROUNDING_SLACK) {
    return null;
  }
  return measured(Math.max(0, left));
}

/** `total` minus `part`, stat by stat; null when a stat would go clearly negative. */
function subtractLine(total: StatLine, part: StatLine): StatLine | null {
  const stats: Record<string, CountValue> = {};
  for (const [statId, value] of Object.entries(total.stats)) {
    const left = difference(value, statOf(part, statId));
    if (left === null) {
      return null;
    }
    stats[statId] = left;
  }
  return { stats, otherwise: total.otherwise };
}

/**
 * Season totals before `date`: the season's totals now minus every game the
 * player has played since, from the game log. Yahoo's game log reaches back
 * only about two months, but every game from the predicted one to today is
 * in it, so the subtraction holds for any game the log has. Games still live
 * are subtracted too, as Yahoo's season totals count them as they happen.
 * Null when the two reads disagree (a total would go negative) or no game was
 * played before the date.
 */
function seasonBefore(
  played: readonly LoggedGame[],
  seasonNow: PeriodTotals,
  date: string
): PeriodTotals | null {
  const since = played.filter((game) => game.date >= date);
  const gamesPlayed = seasonNow.gamesPlayed - since.length;
  if (gamesPlayed <= 0) {
    return null;
  }
  const line =
    since.length === 0
      ? seasonNow.line
      : subtractLine(seasonNow.line, sumLines(since.map((game) => game.line)));
  return line === null ? null : { gamesPlayed, line };
}

/** The last 10 finished games played before `date`; null when there are none. */
function recentBefore(played: readonly LoggedGame[], date: string): PeriodTotals | null {
  const before = played
    .filter((game) => game.date < date && game.state.kind === "final")
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, RECENT_GAMES);
  return before.length === 0
    ? null
    : { gamesPlayed: before.length, line: sumLines(before.map((game) => game.line)) };
}

/**
 * A player's baselines before the game on `date`, from their game log and
 * Yahoo's season totals read now (null when Yahoo had none for them).
 */
export function baselinesBefore(
  log: readonly LoggedGame[],
  seasonNow: PeriodTotals | null,
  date: string
): Baselines {
  const played = log.filter(playedGame);
  return {
    seasonToDate: seasonNow === null ? null : seasonBefore(played, seasonNow, date),
    recent: recentBefore(played, date),
  };
}
