import { addDays, datesFrom } from "@shared/domain";
import type { IsoDate, MatchupDay } from "@/features/league/screens";
import type { ScoringWeek } from "./week-board";

/** The date a Day view shows: today, yesterday or the picked date; the Week view shows none. */
export function shownDate(day: MatchupDay, today: string): string | null {
  if (day === "week") {
    return null;
  }
  if (day === "today") {
    return today;
  }
  return day === "yesterday" ? addDays(today, -1) : day;
}

/** The scoring week holding a date, if any. */
export function weekOfDate(weeks: readonly ScoringWeek[], date: string): ScoringWeek | undefined {
  return weeks.find(({ start, end }) => start <= date && date <= end);
}

/** The week the stepper can't pass: the one holding today, else the last one that has started. */
export function latestWeek(weeks: readonly ScoringWeek[], today: string): ScoringWeek | undefined {
  return weekOfDate(weeks, today) ?? weeks.findLast(({ start }) => start <= today);
}

/** Why a date has no board: it is still to come, or outside every scoring week; null when it has one. */
export function dateProblem(
  weeks: readonly ScoringWeek[],
  date: string,
  today: string
): string | null {
  if (date > today) {
    return `${dayLabel(date, today)} hasn't happened yet.`;
  }
  return weekOfDate(weeks, date) ? null : `${dayLabel(date, today)} isn't in a scoring week.`;
}

/** The first and last day the stepper reaches: the season's first day, and today or the season's end. */
function stepBounds(weeks: readonly ScoringWeek[], today: string): [string, string] | null {
  const first = weeks.at(0)?.start;
  const last = latestWeek(weeks, today);
  return first === undefined || last === undefined
    ? null
    : [first, last.end < today ? last.end : today];
}

/**
 * The day one step before or after a date, kept within the season's first day
 * and today; null at either end. A date outside the season steps to its nearest end.
 */
export function stepDay(
  weeks: readonly ScoringWeek[],
  date: string,
  today: string,
  step: -1 | 1
): string | null {
  const bounds = stepBounds(weeks, today);
  if (bounds === null) {
    return null;
  }
  const [first, last] = bounds;
  if (date < first || date > last) {
    const toward = date < first ? { step: 1, end: first } : { step: -1, end: last };
    return step === toward.step ? toward.end : null;
  }
  const next = addDays(date, step);
  return next < first || next > last ? null : next;
}

/** The week one step before or after, from week 1 to the latest week; null at either end. */
export function stepWeek(
  weeks: readonly ScoringWeek[],
  week: number,
  today: string,
  step: -1 | 1
): number | null {
  const last = latestWeek(weeks, today);
  const next = week + step;
  return next >= 1 && last !== undefined && next <= last.week ? next : null;
}

/** A week in the picker: every day of it up to today, newest week first. */
export interface PickerWeek {
  readonly week: ScoringWeek;
  readonly dates: readonly string[];
}

/** The weeks that have started, newest first, each with its days up to today. */
export function pickerWeeks(weeks: readonly ScoringWeek[], today: string): PickerWeek[] {
  return weeks
    .filter(({ start }) => start <= today)
    .map((week) => ({ week, dates: datesFrom(week.start, week.end < today ? week.end : today) }))
    .reverse();
}

const DAY = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** A date at noon UTC, so formatting in UTC gives the same calendar day everywhere. */
function noonOf(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

/** A date as the board's titles read it: "Today", else "Thu, Nov 5". */
export function boardDateLabel(date: string, today: string): string {
  return date === today ? "Today" : DAY.format(noonOf(date));
}

/** A date as the stepper reads it: "Today", "Yesterday · Nov 10" or "Thu, Nov 5". */
export function dayLabel(date: string, today: string): string {
  const label = boardDateLabel(date, today);
  return date === addDays(today, -1) ? `Yesterday · ${label.split(", ")[1]}` : label;
}

/** A day chip in the picker: "Thu", "Nov" and "5", with today's chip reading "Today". */
export function chipParts(
  date: string,
  today: string
): { weekday: string; month: string; day: string } {
  const [weekday, monthDay] = DAY.format(noonOf(date)).split(", ");
  const [month, day] = monthDay.split(" ");
  return { weekday: date === today ? "Today" : weekday, month, day };
}

/** How a Day view names its date: "Today" for today, else the date itself. */
export function dayParam(date: string, today: string): MatchupDay {
  // Every date here comes from Yahoo's week bounds or addDays, both YYYY-MM-DD.
  return date === today ? "today" : (date as IsoDate);
}
