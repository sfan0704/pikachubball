import { useState } from "react";
import { ChevronLeft, ChevronRight, ChevronDown } from "lucide-react";
import { Link } from "wouter";
import type { WeeksResponse } from "@shared/api/daily-stats";
import { selectionPath, type Selection } from "@/features/league/selection";
import { cn } from "@/lib/utils";
import { CONTROL_BOX_CLASS } from "./control-style";
import { InfoDialog, InfoTerms } from "./InfoDialog";
import { LinkBar } from "./LinkBar";
import {
  chipParts,
  dayLabel,
  dayParam,
  latestWeek,
  pickerWeeks,
  shownDate,
  stepDay,
  stepWeek,
  weekOfDate,
  type PickerWeek,
} from "./matchup-period";
import { PickerPopup } from "./PickerPopup";
import { weekFor, weekLabel, type ScoringWeek } from "./week-board";

type Weeks = WeeksResponse["weeks"];

interface PeriodControlProps {
  selection: Selection;
  weeks: Weeks;
  today: string;
}

/** Where a day goes: Matchup Today for today, else that date. The picked opponent stays. */
function dayHref(selection: Selection, date: string, today: string): string {
  return selectionPath({ ...selection, day: dayParam(date, today), scope: "current" });
}

/** Where a week goes: Matchup Week, the week holding today as "current" so its link stays short. */
function weekHref(selection: Selection, week: number, current: number | undefined): string {
  return selectionPath({ ...selection, day: "week", scope: week === current ? "current" : week });
}

const STEP =
  "flex h-full w-9 shrink-0 items-center justify-center rounded-md text-[#111827] hover:bg-[#E5E7EB] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-foreground dark:hover:bg-muted";

/** A step arrow: a link, or a greyed mark at the season's first day or today. */
function StepLink({ href, label, next }: { href: string | null; label: string; next: boolean }) {
  const Icon = next ? ChevronRight : ChevronLeft;
  return href === null ? (
    <span aria-hidden className={cn(STEP, "text-[#C9CED6] dark:text-muted-foreground/40")}>
      <Icon className="size-5" />
    </span>
  ) : (
    <Link href={href} aria-label={label} className={STEP}>
      <Icon className="size-5" />
    </Link>
  );
}

/** What the stepper shows and where its arrows, Day | Week and "back to now" links go. */
interface PeriodModel {
  isDay: boolean;
  label: string;
  /** The date shown in Day mode, else null. */
  date: string | null;
  /** The week shown, or the week holding the shown date. */
  week: ScoringWeek | undefined;
  previous: string | null;
  next: string | null;
  dayLink: string;
  weekLink: string;
  backToNow: { label: string; href: string } | null;
}

/** The Day view's model: stepping by day, Week opening the week holding the date. */
function dayModel({ selection, weeks, today }: PeriodControlProps, date: string): PeriodModel {
  const current = weekOfDate(weeks, today)?.week;
  const week = weekOfDate(weeks, date);
  const step = (by: -1 | 1) => {
    const to = stepDay(weeks, date, today, by);
    return to === null ? null : dayHref(selection, to, today);
  };
  const todayLink = dayHref(selection, today, today);
  return {
    isDay: true,
    label: dayLabel(date, today),
    date,
    week,
    previous: step(-1),
    next: step(1),
    dayLink: todayLink,
    weekLink: weekHref(selection, (week ?? latestWeek(weeks, today))?.week ?? 1, current),
    backToNow: date === today ? null : { label: "Today", href: todayLink },
  };
}

/** The Week view's model: stepping by week between week 1 and this week. */
function weekModel({ selection, weeks, today }: PeriodControlProps): PeriodModel {
  const current = weekOfDate(weeks, today)?.week;
  const week = weekFor(weeks, selection.scope, today);
  const step = (by: -1 | 1) => {
    const to = week ? stepWeek(weeks, week.week, today, by) : null;
    return to === null ? null : weekHref(selection, to, current);
  };
  return {
    isDay: false,
    label: week ? weekLabel(week) : "Pick a week",
    date: null,
    week,
    previous: step(-1),
    next: step(1),
    dayLink: dayHref(selection, today, today),
    weekLink: weekHref(selection, (week ?? latestWeek(weeks, today))?.week ?? 1, current),
    backToNow:
      current === undefined || week?.week === current
        ? null
        : { label: "This week", href: weekHref(selection, current, current) },
  };
}

function periodModel(props: PeriodControlProps): PeriodModel {
  const date = shownDate(props.selection.day, props.today);
  return date === null ? weekModel(props) : dayModel(props, date);
}

/** One week in the picker: its link, and its days behind a toggle. */
function PickerWeekRow({
  item,
  model,
  current,
  props,
  onPick,
}: {
  item: PickerWeek;
  model: PeriodModel;
  /** The week holding today, if any. */
  current: number | undefined;
  props: PeriodControlProps;
  onPick: () => void;
}) {
  const { week, dates } = item;
  const [expanded, setExpanded] = useState(model.week?.week === week.week);
  const isShown = !model.isDay && model.week?.week === week.week;
  return (
    <li className="py-1.5">
      <div className="flex items-center gap-2">
        <Link
          href={weekHref(props.selection, week.week, current)}
          onClick={onPick}
          aria-current={isShown ? "page" : undefined}
          className={cn(
            "flex min-h-10 flex-1 items-center gap-2 rounded-md px-2 text-[13px] font-semibold text-[#111827] dark:text-foreground",
            isShown
              ? "outline outline-2 -outline-offset-2 outline-[#111827] dark:outline-foreground"
              : "hover:bg-[#F3F4F6] dark:hover:bg-muted"
          )}
        >
          {weekLabel(week)}
          {week.week === current && (
            <span className="text-[11px] font-medium text-[#4B5563] dark:text-muted-foreground">
              This week
            </span>
          )}
        </Link>
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`Days in week ${week.week}`}
          onClick={() => setExpanded((value) => !value)}
          className="flex min-h-10 items-center gap-0.5 rounded-md px-2 text-xs font-semibold text-[#4B5563] hover:bg-[#F3F4F6] dark:text-muted-foreground dark:hover:bg-muted"
        >
          Days
          <ChevronDown className={cn("size-4", expanded && "rotate-180")} aria-hidden />
        </button>
      </div>
      {expanded && <DayChips dates={dates} model={model} props={props} onPick={onPick} />}
    </li>
  );
}

/** A week's days as chips, the shown one outlined. */
function DayChips({
  dates,
  model,
  props,
  onPick,
}: {
  dates: readonly string[];
  model: PeriodModel;
  props: PeriodControlProps;
  onPick: () => void;
}) {
  return (
    <ul className="grid grid-cols-7 gap-1 px-1 pt-1.5">
      {dates.map((date) => {
        const { weekday, month, day } = chipParts(date, props.today);
        const isShown = date === model.date;
        return (
          <li key={date}>
            <Link
              href={dayHref(props.selection, date, props.today)}
              onClick={onPick}
              aria-current={isShown ? "page" : undefined}
              className={cn(
                "flex min-h-11 flex-col items-center justify-center rounded-md bg-[#F3F4F6] text-[11px] leading-tight dark:bg-muted",
                isShown &&
                  "bg-white outline outline-2 -outline-offset-2 outline-[#111827] dark:bg-background dark:outline-foreground"
              )}
            >
              {/* Read as "Thu, Nov 5"; the chip shows only "Thu" over "5". */}
              <span className="sr-only">{`${weekday}, ${month} ${day}`}</span>
              <span aria-hidden className="text-[#4B5563] dark:text-muted-foreground">
                {weekday}
              </span>
              <span aria-hidden className="font-semibold text-[#111827] dark:text-foreground">
                {day}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The stepper's label, opening the picker of every week and day so far. */
function PeriodPicker({ props, model }: { props: PeriodControlProps; model: PeriodModel }) {
  const [open, setOpen] = useState(false);
  const current = weekOfDate(props.weeks, props.today)?.week;
  return (
    <PickerPopup
      open={open}
      onOpenChange={setOpen}
      title="Go to a day or week"
      align="left-10"
      testId="period-picker"
      trigger={
        <button
          type="button"
          aria-label={`${model.label}. Pick a day or week`}
          className="flex h-full min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-bold text-[#111827] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-foreground"
          data-testid="period-label"
        >
          <span className="truncate">{model.label}</span>
          <ChevronDown className="size-4 shrink-0 text-[#4B5563]" aria-hidden />
        </button>
      }
    >
      <ul className="divide-y divide-[#E5E7EB] dark:divide-border">
        {pickerWeeks(props.weeks, props.today).map((item) => (
          <PickerWeekRow
            key={item.week.week}
            item={item}
            model={model}
            current={current}
            props={props}
            onPick={() => setOpen(false)}
          />
        ))}
      </ul>
    </PickerPopup>
  );
}

/** What Matchup's ⓘ explains. */
const MATCHUP_TERMS = [
  {
    term: "Games played",
    text: "Games already played (or under way) / all games this week for each team, as Yahoo shows it. Only players in a starting slot count.",
    yours: null,
  },
];

/**
 * Matchup's period: Day | Week, a stepper one day or week at a time, and a
 * picker of every week and day so far, with the ⓘ at the right end. One row
 * from md; on a phone the stepper has its own row under the bar. Each choice is a URL, and a picked
 * opponent stays across them.
 */
export function PeriodControl(props: PeriodControlProps) {
  const model = periodModel(props);
  const unit = model.isDay ? "day" : "week";
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      data-testid="matchup-period"
    >
      <LinkBar
        label="Day or week"
        testId="matchup-days"
        items={[
          { key: "day", label: "Day", href: model.dayLink, current: model.isDay },
          { key: "week", label: "Week", href: model.weekLink, current: !model.isDay },
        ]}
      />
      <div
        className={cn(
          CONTROL_BOX_CLASS,
          "relative col-span-2 row-start-2 flex items-center p-px md:col-span-1 md:col-start-2 md:row-start-1"
        )}
        data-testid="period-stepper"
      >
        <StepLink href={model.previous} label={`Previous ${unit}`} next={false} />
        <PeriodPicker props={props} model={model} />
        <StepLink href={model.next} label={`Next ${unit}`} next />
        {model.backToNow && (
          <Link
            href={model.backToNow.href}
            className="mr-2 ml-1 shrink-0 whitespace-nowrap rounded-md px-1 text-xs font-semibold text-[#1D4ED8] underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-[#93C5FD]"
          >
            {model.backToNow.label}
          </Link>
        )}
      </div>
      <InfoDialog title="How to read Matchup" description="What games played means.">
        <InfoTerms items={MATCHUP_TERMS} />
      </InfoDialog>
    </div>
  );
}
