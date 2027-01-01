/**
 * What only the Analytics screen shows of the week (FAN-229): why the user's
 * team is ahead or behind and where the week is heading. It uses what the
 * actions section already read, so it asks Yahoo for nothing more.
 */
import {
  appearance,
  gamesPlayed,
  recentBaseline,
  weekDiff,
  type CountedGame,
  type PeriodTotals,
  type TeamRow,
  type WeekForecast,
} from "../../../shared/domain";
import type { ActionsRead } from "./report-actions-reads";

/** A player's average before a date; null for one without enough logged games. */
function baselineOf(read: ActionsRead, playerKey: string, before: string): PeriodTotals | null {
  const log = read.rostered.logs.get(playerKey) ?? read.available.logs.get(playerKey);
  return log === undefined ? null : recentBaseline(log, before);
}

/** The games a team's starters have played this week, each with the average they came in with. */
function countedOf(read: ActionsRead, teamIndex: number): CountedGame[] {
  const { start } = read.week.week;
  return read.week.ranges[teamIndex].days.flatMap(({ date, players }) =>
    players
      .filter(({ isStartingSlot, line }) => isStartingSlot && appearance(line) === "played")
      .map(({ player: { playerKey, nbaTeam }, line }) => ({
        line,
        // The week itself counts only for a player with too few games before it.
        baseline: baselineOf(read, playerKey, start) ?? baselineOf(read, playerKey, read.today),
        live: date === read.today && read.live.has(nbaTeam),
      }))
  );
}

/** The week's differences and the games behind them; null in a week without an opponent. */
function diffOut(
  read: ActionsRead,
  { mine, theirs }: { readonly mine?: TeamRow; readonly theirs?: TeamRow },
  forecast: WeekForecast | null
) {
  if (mine === undefined || theirs === undefined || forecast === null) {
    return null;
  }
  const played = ({ games }: TeamRow) => (games === null ? null : gamesPlayed(games).played);
  return {
    gamesPlayed: { mine: played(mine), theirs: played(theirs) },
    gamesLeft: forecast.gamesLeft ?? { mine: null, theirs: null },
    categories: weekDiff(countedOf(read, 0), countedOf(read, 1), forecast),
  };
}

/** The week's differences. */
export function outlookOut(
  read: ActionsRead,
  teams: { readonly mine?: TeamRow; readonly theirs?: TeamRow },
  forecast: WeekForecast | null
) {
  return { outlook: { diff: diffOut(read, teams, forecast) } };
}
