/**
 * Intentional-sitting weeks (FAN-170): a team that starts only a few players
 * to target FG%, FT% and TO loses every counting category in all-play, so its
 * strength looks low and its luck large. Such a week is skipped: the team gets
 * no all-play, per-game all-play, luck or category ranks for it and is left
 * out of everyone else's.
 */
import {
  addRecords,
  officialWeekRecords,
  seasonAllPlay,
  weeklyAllPlay,
  type AllPlayTable,
  type TeamCategoryValues,
} from "./all-play";
import { gamesPlayed } from "./daily-stats";
import { categoryRanks, type CategoryRanks } from "./fantasy-rules";
import { weeklyPerGameAllPlay, type PerGameCategory } from "./per-game";
import type { MatchupPairing, TeamRecord, TeamTable, WeekGames } from "./team-table";

/**
 * A week is skipped for a team whose games played are under this share of the
 * week's league median. Measured on a real 14-team league's first 8 weeks: 108
 * of 112 team-weeks were at 83% or more and the other 4 at 67% or less.
 */
export const SKIPPED_WEEK_SHARE = 0.7;

/** One team's values and games for one week. */
export interface TeamWeekValues extends TeamCategoryValues {
  /** The week's starting-slot games; null when Yahoo didn't say. */
  readonly games: WeekGames | null;
}

/** One week of the league, as luck needs it. */
export interface LeagueWeek {
  readonly week: number;
  /** Whether the week is still being played; Yahoo's season record doesn't include it yet. */
  readonly inProgress: boolean;
  readonly categories: readonly PerGameCategory[];
  readonly teams: readonly TeamWeekValues[];
  readonly pairings: readonly MatchupPairing[];
}

/** The part of a week that decides who is skipped in it. */
interface GamesWeek extends Pick<LeagueWeek, "week" | "inProgress"> {
  readonly teams: readonly Pick<TeamWeekValues, "teamKey" | "games">[];
}

/** A week a team was skipped in, with the numbers that decided it. */
export interface SkippedWeek {
  readonly week: number;
  /** Games played (completed plus live); null when unknown, which also skips the week. */
  readonly played: number | null;
  /** The league's median games played that week, over the teams whose games are known. */
  readonly median: number | null;
}

/**
 * All-play and luck for a period with skipped weeks left out: all-play from
 * the counted weeks only, and each team's official record over those weeks.
 */
export interface CountedPeriod {
  readonly allPlay: AllPlayTable;
  /** All-play with counting stats per game played, over the same counted weeks. */
  readonly perGameAllPlay: AllPlayTable;
  /** The official record luck compares with: the team's counted weeks only. */
  readonly countedRecords: Readonly<Record<string, TeamRecord>>;
  /** Each team's skipped weeks, in week order; teams with none are absent. */
  readonly skippedWeeks: Readonly<Record<string, readonly SkippedWeek[]>>;
  /** Weeks in the period so far, the one in progress included. */
  readonly weeks: number;
}

/** The median of the values; null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The teams skipped in one week, keyed by team key: games played under the
 * share of the league median once the week is finished, or unknown games in
 * any week. A week in progress isn't held to the cut-off: teams' games fall on
 * different days, so ordinary teams can be far below the median partway.
 */
export function weekSkips(
  { week, inProgress, teams }: GamesWeek,
  share: number = SKIPPED_WEEK_SHARE
): Readonly<Record<string, SkippedWeek>> {
  const played = new Map(
    teams.map((team) => [team.teamKey, team.games ? gamesPlayed(team.games).played : null])
  );
  const known = [...played.values()].filter((games): games is number => games !== null);
  const weekMedian = median(known);
  const skips: Record<string, SkippedWeek> = {};
  for (const [teamKey, games] of played) {
    const tooFew =
      !inProgress && weekMedian !== null && games !== null && games < share * weekMedian;
    if (games === null || tooFew) {
      skips[teamKey] = { week, played: games, median: weekMedian };
    }
  }
  return skips;
}

/** Whether the table is of the week still being played. */
export function isWeekInProgress({ scope, settings }: TeamTable): boolean {
  return scope.kind === "week" && scope.week === settings.currentWeek && !settings.isFinished;
}

/** The teams a week's table skips; none for the season, whose totals keep every week. */
export function skippedTeams(table: TeamTable): ReadonlySet<string> {
  if (table.scope.kind !== "week") {
    return new Set();
  }
  const { week } = table.scope;
  return new Set(
    Object.keys(weekSkips({ week, inProgress: isWeekInProgress(table), teams: table.teams }))
  );
}

/** Category ranks among the teams the table counts: a skipped team has none and moves nobody down. */
export function countedCategoryRanks(table: TeamTable): CategoryRanks {
  const skipped = skippedTeams(table);
  return categoryRanks({
    ...table,
    teams: table.teams.map((team) =>
      skipped.has(team.teamKey) ? { ...team, categoryValues: {} } : team
    ),
  });
}

/** One week's all-play and per-game all-play among the teams that week counted for. */
function countedAllPlay(
  week: LeagueWeek,
  skips: Readonly<Record<string, SkippedWeek>>
): Pick<CountedPeriod, "allPlay" | "perGameAllPlay"> {
  const counted = week.teams.filter((team) => !(team.teamKey in skips));
  return {
    allPlay: weeklyAllPlay(week.categories, counted),
    perGameAllPlay: weeklyPerGameAllPlay(week.categories, counted),
  };
}

/**
 * A single week: skipped teams get no all-play and no luck, and are left out
 * of the others' all-play. An opponent that counted keeps its own result.
 */
export function countedWeek(week: LeagueWeek, share: number = SKIPPED_WEEK_SHARE): CountedPeriod {
  const skips = weekSkips(week, share);
  const official = officialWeekRecords(week.categories, week.teams, week.pairings);
  return {
    ...countedAllPlay(week, skips),
    countedRecords: Object.fromEntries(
      Object.entries(official).filter(([teamKey]) => !(teamKey in skips))
    ),
    skippedWeeks: Object.fromEntries(
      Object.entries(skips).map(([teamKey, skipped]) => [teamKey, [skipped]])
    ),
    weeks: 1,
  };
}

/** A record with another taken off it. */
function subtractRecord(a: TeamRecord, b: TeamRecord): TeamRecord {
  return { wins: a.wins - b.wins, losses: a.losses - b.losses, ties: a.ties - b.ties };
}

function isRecord(record: TeamRecord): boolean {
  return record.wins >= 0 && record.losses >= 0 && record.ties >= 0;
}

const NO_RESULTS: TeamRecord = { wins: 0, losses: 0, ties: 0 };

/**
 * The season: all-play adds up only the weeks each team counted, and luck uses
 * Yahoo's season record minus the team's official result in each finished
 * skipped week. One in progress (skipped for unknown games) isn't taken off, since Yahoo's
 * record doesn't include that week yet. A team whose record would go below
 * zero gets no counted record, so no luck, rather than a made-up one.
 */
export function countedSeason(
  weeks: readonly LeagueWeek[],
  seasonRecords: Readonly<Record<string, TeamRecord>>,
  share: number = SKIPPED_WEEK_SHARE
): CountedPeriod {
  const skippedWeeks: Record<string, SkippedWeek[]> = {};
  const takenOff: Record<string, TeamRecord> = {};
  const inOrder = [...weeks].sort((a, b) => a.week - b.week);
  const allPlays = inOrder.map((week) => {
    const skips = weekSkips(week, share);
    const official = officialWeekRecords(week.categories, week.teams, week.pairings);
    for (const [teamKey, skipped] of Object.entries(skips)) {
      skippedWeeks[teamKey] = [...(skippedWeeks[teamKey] ?? []), skipped];
      if (!week.inProgress && official[teamKey]) {
        takenOff[teamKey] = addRecords(takenOff[teamKey] ?? NO_RESULTS, official[teamKey]);
      }
    }
    return countedAllPlay(week, skips);
  });
  return {
    allPlay: seasonAllPlay(allPlays.map((week) => week.allPlay)),
    perGameAllPlay: seasonAllPlay(allPlays.map((week) => week.perGameAllPlay)),
    countedRecords: Object.fromEntries(
      Object.entries(seasonRecords).flatMap(([teamKey, record]) => {
        const counted = subtractRecord(record, takenOff[teamKey] ?? NO_RESULTS);
        // Yahoo's record not holding the skipped weeks' results means the two disagree: no luck is claimed.
        return isRecord(counted) ? [[teamKey, counted]] : [];
      })
    ),
    skippedWeeks,
    weeks: weeks.length,
  };
}
