/**
 * What only the Analytics screen shows of the week (FAN-229): why the user's
 * team is ahead or behind and where the week is heading, and the available
 * players' last 30 days. It uses what the actions section already read, so it
 * asks Yahoo for nothing more.
 */
import {
  addDays,
  appearance,
  gamesPlayed,
  mayPlay,
  recentBaseline,
  REPORT_CUTOFFS,
  topShares,
  weekDiff,
  type AheadGames,
  type CountedGame,
  type LeagueCategory,
  type PeriodTotals,
  type TeamRow,
} from "../../../shared/domain";
import { datesLeft, rosterToday } from "./report-actions-lineup";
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

/** The games left of the starters a team has now, without those who are out. */
function aheadOf(read: ActionsRead, teamIndex: number): AheadGames[] {
  return rosterToday(read, teamIndex)
    .filter(
      ({ player, isStartingSlot }) =>
        isStartingSlot && mayPlay(player.injuryToday?.designation ?? null)
    )
    .map(({ player: { playerKey, nbaTeam } }) => ({
      baseline: baselineOf(read, playerKey, read.today),
      games: datesLeft(read, nbaTeam)?.length ?? 0,
    }));
}

/** The week's differences and the games behind them; null in a week without an opponent. */
function diffOut(
  read: ActionsRead,
  { mine, theirs }: { readonly mine?: TeamRow; readonly theirs?: TeamRow },
  categories: readonly LeagueCategory[]
) {
  if (mine === undefined || theirs === undefined) {
    return null;
  }
  const [me, them] = [0, 1].map((index) => ({
    counted: countedOf(read, index),
    ahead: aheadOf(read, index),
  }));
  const played = ({ games }: TeamRow) => (games === null ? null : gamesPlayed(games).played);
  const left = (ahead: readonly AheadGames[]) => ahead.reduce((sum, { games }) => sum + games, 0);
  return {
    gamesPlayed: { mine: played(mine), theirs: played(theirs) },
    gamesLeft: { mine: left(me.ahead), theirs: left(them.ahead) },
    categories: weekDiff(me, them, categories),
  };
}

/** Every available player's last 30 days, those with enough games to be ranked. */
function last30Out(read: ActionsRead, categories: readonly LeagueCategory[]) {
  const periods = new Map<string, PeriodTotals>();
  for (const [playerKey, season] of read.available.periods.season) {
    const recent =
      season.gamesPlayed < REPORT_CUTOFFS.pickupMinGames
        ? null
        : baselineOf(read, playerKey, addDays(read.reportDate, 1));
    if (recent !== null) {
      periods.set(playerKey, recent);
    }
  }
  return topShares(periods, categories);
}

/** The week's differences, and the averages of the available players who are ranked. */
export function outlookOut(
  read: ActionsRead,
  teams: { readonly mine?: TeamRow; readonly theirs?: TeamRow },
  categories: readonly LeagueCategory[],
  ranked: ReadonlySet<string>
) {
  const last30 = [...last30Out(read, categories)].filter(([playerKey]) => ranked.has(playerKey));
  return {
    outlook: { diff: diffOut(read, teams, categories), last30: Object.fromEntries(last30) },
  };
}
