/**
 * The Players screen's rows: Yahoo's page of the player pool (D5) joined with
 * the period's averages (D4) and the league schedule (D6), and the filters
 * Yahoo can't apply itself (NBA team, tonight, tomorrow, back-to-back, games
 * left this week), which the screen applies to each Yahoo page it reads.
 */
import type { PlayerListResponse, PlayerStatsResponse, StatPeriod } from "@shared/api/daily-stats";
import {
  perGameAverages,
  versusAverage,
  type LeagueCategory,
  type TeamSchedule,
} from "@shared/domain";
import { averageValueText, categoryLabel, UNAVAILABLE } from "@/features/league/categories";

/** One player of the page, as Yahoo lists them. */
export type ListedPlayer = PlayerListResponse["players"][number];

/** Which list is shown: Yahoo's owned players, or everyone else (free agents and waivers). */
export type PlayerPool = "notOwned" | "owned";

/** The schedule filter; one choice at a time. */
export type ScheduleFilter = "any" | "tonight" | "tomorrow" | "backToBack";

/** What the screen filters on after Yahoo returns the page. */
export interface PageFilters {
  /** An NBA team abbreviation, or null for every team. */
  readonly nbaTeam: string | null;
  readonly schedule: ScheduleFilter;
  /** At least this many games left this week; 0 for any. */
  readonly minGamesLeft: number;
}

/** The pool names as the list bar shows them. */
export const POOL_LABELS: Readonly<Record<PlayerPool, string>> = {
  notOwned: "Not owned",
  owned: "Owned",
};

/** The schedule choices as the schedule bar shows them. */
export const SCHEDULE_LABELS: Readonly<Record<ScheduleFilter, string>> = {
  any: "Any day",
  tonight: "Tonight",
  tomorrow: "Tomorrow",
  backToBack: "B2B",
};

/** The period names as the stats bar shows them. */
export const PERIOD_LABELS: Readonly<Record<StatPeriod, string>> = {
  season: "Season",
  last7: "Last 7",
  last30: "Last 30",
};

/** What each period's values are, beside the player count. */
export const PERIOD_CAPTIONS: Readonly<Record<StatPeriod, string>> = {
  season: "season avg per game",
  last7: "last 7 days per game",
  last30: "last 30 days per game",
};

/** Yahoo's eligible positions and its two composite slots. */
export const POSITIONS = ["PG", "SG", "G", "SF", "PF", "F", "C"] as const;

/** "25 players" or "1 player": how many rows pass the filters. */
export function playerCountText(count: number): string {
  return `${count} ${count === 1 ? "player" : "players"}`;
}

/** How many of the sheet's filters (position, NBA team, games left) are on, for the Filters badge. */
export function activeFilterCount(position: string | null, filters: PageFilters): number {
  return [position !== null, filters.nbaTeam !== null, filters.minGamesLeft > 0].filter(Boolean)
    .length;
}

/** Yahoo's status for a player who isn't active in the NBA right now. */
const INACTIVE = "NA";

/** Whether Yahoo lists the player as not active (NA). */
export function isInactive(player: ListedPlayer["player"]): boolean {
  return player.injuryToday?.designation === INACTIVE;
}

/** The Yahoo status to ask for: not owned is Yahoo's "available", which includes waivers. */
export function poolStatus(pool: PlayerPool): "available" | "owned" {
  return pool === "owned" ? "owned" : "available";
}

/** "Wed": the weekday of a US Eastern date, as Yahoo names a waiver clear day. */
function weekdayOf(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
}

/** Who has the player: their fantasy team, "Clears Sun" for waivers, or nothing for a free agent. */
export function ownershipText(ownership: ListedPlayer["ownership"]): string | null {
  if (ownership.kind === "team") {
    return ownership.teamName;
  }
  return ownership.kind === "waivers" ? `Clears ${weekdayOf(ownership.clearsOn)}` : null;
}

/** The player's Yahoo rank as the card shows it, or null when Yahoo has none. */
export function rankText(rank: ListedPlayer["rank"]): string | null {
  return rank === null ? null : `Rank ${rank}`;
}

/** "42%", or "<1%" when Yahoo leaves the value out, which it does under 1%; never 0. */
export function rosteredText(rostered: ListedPlayer["rostered"]): string {
  return rostered.percent === null ? "<1%" : `${rostered.percent}%`;
}

/** This week's change in percentage points, as an arrow and size: "▲3", "▼2" or "±0". */
export function rosteredChangeText(change: number): string {
  if (change === 0) {
    return "±0";
  }
  return change > 0 ? `▲${change}` : `▼${Math.abs(change)}`;
}

/** A week-strip day's width and the gap between days, in px: the card draws them and the table's week column fits them. */
export const WEEK_DAY_PX = { size: 17, gap: 2 } as const;

/** The table's narrowest week column, in rem: room for "This week" and "3/3 left" under a seven-day strip. */
const WEEK_COLUMN_MIN_REM = 8.25;

/**
 * The table's week column, in rem: wide enough for every day of the scoring
 * week at full size, as a league's two-week weeks need twice the room.
 */
export function weekColumnRem(dayCount: number): number {
  const strip = dayCount * WEEK_DAY_PX.size + Math.max(dayCount - 1, 0) * WEEK_DAY_PX.gap;
  return Math.max(WEEK_COLUMN_MIN_REM, strip / 16);
}

/** The most days any team's strip shows: the scoring week's length, or 0 before the schedule arrives. */
export function weekDayCount(schedules: ReadonlyMap<string, TeamSchedule>): number {
  return Math.max(0, ...Array.from(schedules.values(), (schedule) => schedule.weekDays.length));
}

/** One day of the week strip on a player card. */
export interface WeekStripDay {
  readonly date: string;
  /** The weekday's short name and first letter: "Mon" and "M". */
  readonly name: string;
  readonly letter: string;
  readonly plays: boolean;
  readonly past: boolean;
  readonly today: boolean;
}

/** The scoring week's days for the card's strip, marked against today's Eastern date. */
export function weekStrip(schedule: TeamSchedule, today: string): WeekStripDay[] {
  return schedule.weekDays.map(({ date, plays }) => ({
    date,
    name: weekdayOf(date),
    letter: weekdayOf(date).charAt(0),
    plays,
    past: date < today,
    today: date === today,
  }));
}

/** "2/3 left": games left this week over the week's games, so the number has a reference. */
export function gamesLeftText(schedule: TeamSchedule): string {
  return `${schedule.gamesLeftThisWeek}/${schedule.gamesThisWeek} left`;
}

/** "Nov 9–15" or "Nov 30–Dec 6": the scoring week's dates for the games-left filter. */
export function weekRangeText(start: string, end: string): string {
  const format = (date: string, withMonth: boolean) =>
    new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
      ...(withMonth ? { month: "short" } : {}),
      day: "numeric",
      timeZone: "UTC",
    });
  return `${format(start, true)}–${format(end, start.slice(5, 7) !== end.slice(5, 7))}`;
}

/** Whether the filters need the team's schedule: a schedule choice or a games-left minimum. */
function needsSchedule(filters: PageFilters): boolean {
  return filters.schedule !== "any" || filters.minGamesLeft > 0;
}

/** Whether an NBA team's players pass the page filters; a team missing from the schedule fails any schedule filter. */
function teamFits(
  nbaTeam: string,
  schedule: TeamSchedule | undefined,
  filters: PageFilters
): boolean {
  if (filters.nbaTeam !== null && nbaTeam !== filters.nbaTeam) {
    return false;
  }
  if (!needsSchedule(filters)) {
    return true;
  }
  if (schedule === undefined || schedule.gamesLeftThisWeek < filters.minGamesLeft) {
    return false;
  }
  return filters.schedule === "any" || schedule[filters.schedule];
}

/** Whether a player passes the page filters; an NBA team missing from the schedule fails any schedule filter. */
export function passesFilters(
  player: ListedPlayer["player"],
  schedule: TeamSchedule | undefined,
  filters: PageFilters
): boolean {
  return teamFits(player.nbaTeam, schedule, filters);
}

/**
 * Whether no player on any page can pass the filters: they depend only on a
 * player's NBA team, and no team in the schedule fits them. Teams missing from
 * the schedule fail every schedule filter, so the schedule's teams decide it.
 * False before the schedule arrives, when it can't be told yet.
 */
export function noTeamFits(
  schedules: ReadonlyMap<string, TeamSchedule>,
  filters: PageFilters
): boolean {
  if (!needsSchedule(filters) || schedules.size === 0) {
    return false;
  }
  return !Array.from(schedules).some(([nbaTeam, schedule]) => teamFits(nbaTeam, schedule, filters));
}

/** Whether a period's average is clearly better or worse than the season's; null when close or unknown. */
export type AverageTone = "better" | "worse" | null;

/** One category's average as the row shows it. */
export interface AverageCell {
  /** The category's stat id. */
  readonly key: string;
  readonly label: string;
  readonly text: string;
  readonly tone: AverageTone;
}

/** A player's period totals, as D4 sends them. */
export type PlayerTotals = PlayerStatsResponse["players"][number];

/**
 * Small swings aren't signal: a percentage must move 3 points, a counting stat
 * half a unit or a tenth of the season average, whichever is more.
 */
function toneAgainst(
  category: LeagueCategory,
  value: number | null,
  season: number | null
): AverageTone {
  const result = versusAverage(category, value, season);
  return result === "better" || result === "worse" ? result : null;
}

/**
 * The per-game average in each of the league's categories for a player;
 * unknown until the period's stats arrive, and never 0 for missing. With the
 * season's totals, each cell also says whether the period is clearly above or
 * below the season average.
 */
export function averageCells(
  categories: readonly LeagueCategory[],
  totals: PlayerTotals | null,
  season: PlayerTotals | null = null
): AverageCell[] {
  const averages = totals === null ? null : perGameAverages(totals, categories);
  const baseline = season === null ? null : perGameAverages(season, categories);
  return categories.map((category) => {
    const value = averages?.[category.statId] ?? null;
    return {
      key: category.statId,
      label: categoryLabel(category),
      text: value === null ? UNAVAILABLE : averageValueText(category, value),
      tone: toneAgainst(category, value, baseline?.[category.statId] ?? null),
    };
  });
}

/** The NBA teams to offer in the team filter: every team the schedule or the page names, A to Z. */
export function nbaTeamChoices(
  scheduleTeams: readonly string[],
  page: readonly ListedPlayer[]
): string[] {
  return [...new Set([...scheduleTeams, ...page.map(({ player }) => player.nbaTeam)])].sort();
}

/** "Players 26–50": the page's place in Yahoo's list, from its first player to the last one checked. */
export function pageRangeText(first: number, last: number): string {
  return last < first ? "No players" : `Players ${first}–${last}`;
}
