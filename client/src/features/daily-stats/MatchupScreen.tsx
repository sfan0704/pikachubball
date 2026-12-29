import { useState, type ReactNode } from "react";
import type { WeeksResponse } from "@shared/api/daily-stats";
import type { DailyPlayer } from "@shared/api/daily-stats-values";
import { nbaDateOf } from "@shared/domain";
import { useLocation } from "wouter";
import { useWeeks } from "@/api/daily-stats-hooks";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { selectionPath, type Selection } from "@/features/league/selection";
import { useNow } from "@/features/league/useNow";
import { DatasetState } from "./DatasetState";
import { boardDateLabel, dateProblem, shownDate, weekOfDate } from "./matchup-period";
import { MatchupDayBoard } from "./MatchupDayBoard";
import { MatchupTop } from "./MatchupTop";
import { MatchupWeekBoard } from "./MatchupWeekBoard";
import { PeriodControl } from "./PeriodControl";
import { PlayerDetailSheet } from "./PlayerDetailSheet";
import { weekFor } from "./week-board";

interface MatchupScreenProps {
  selection: Selection;
  onPickLeague: () => void;
}

type Weeks = WeeksResponse["weeks"];

/** What every view of the screen shares: the period control and how to pick an opponent. */
interface ViewProps {
  selection: Selection;
  /** The season's scoring weeks, or undefined while they load (only Today shows meanwhile). */
  weeks: Weeks | undefined;
  today: string;
  now: number;
  onPickLeague: () => void;
  periodControl: ReactNode;
  onPickOpponent: (teamKey: string) => void;
}

/** The period control's place while the weeks load, so the sticky block keeps its height. */
function PeriodLoading() {
  return (
    <div
      className="h-[86px] animate-pulse rounded-[10px] bg-[#E5E7EB] lg:h-9 dark:bg-muted"
      role="status"
      aria-label="Loading"
    />
  );
}

/** The sticky block and a message where a board would be, for a day or week that has none. */
function NoBoard({ periodControl, message }: { periodControl: ReactNode; message: string }) {
  return (
    <div className="space-y-5">
      <MatchupTop>{periodControl}</MatchupTop>
      <p className="text-sm text-muted-foreground" role="status" data-testid="matchup-week">
        {message}
      </p>
    </div>
  );
}

/** The Week view: the chosen week's board, or why there is none. */
function WeekView(props: ViewProps & { weeks: Weeks }) {
  const { selection, weeks, today } = props;
  const current = weekFor(weeks, "current", today);
  const shown = weekFor(weeks, selection.scope, today);
  const missing =
    shown === undefined
      ? selection.scope === "current"
        ? "Today isn't in a scoring week."
        : "This league has no such week."
      : shown.start > today
        ? `Week ${shown.week} hasn't started.`
        : null;
  if (missing !== null || shown === undefined) {
    return <NoBoard periodControl={props.periodControl} message={missing ?? ""} />;
  }
  return (
    <MatchupWeekBoard
      key={`${shown.week}|${selection.opponent}`}
      leagueKey={selection.leagueKey}
      teamKey={selection.teamKey}
      week={shown}
      isCurrentWeek={shown.week === current?.week}
      today={today}
      now={props.now}
      onPickLeague={props.onPickLeague}
      dayBar={props.periodControl}
      pickedOpponent={selection.opponent}
      onPickOpponent={props.onPickOpponent}
    />
  );
}

interface DayViewProps extends ViewProps {
  date: string;
  openPlayer: DailyPlayer | null;
  onOpenPlayer: (player: DailyPlayer) => void;
  showPanel: boolean;
}

/** Which table a date's board reads, and its totals title; null when the date has no board. */
function dayWeek(weeks: Weeks | undefined, date: string, today: string) {
  // Today is always in the current week's table, so its board needn't wait for the weeks.
  if (date === today && weeks === undefined) {
    return { scope: "current", totalsTitle: "Week to date" } as const;
  }
  const week =
    weeks && dateProblem(weeks, date, today) === null ? weekOfDate(weeks, date) : undefined;
  if (weeks === undefined || week === undefined) {
    return null;
  }
  const isCurrentWeek = week.week === weekOfDate(weeks, today)?.week;
  return isCurrentWeek
    ? ({ scope: "current", totalsTitle: "Week to date" } as const)
    : { scope: week.week, totalsTitle: `Week ${week.week} total` };
}

/** The Day view: one date's board in the week holding it, or why there is none. */
function DayView(props: DayViewProps) {
  const { selection, weeks, today, date } = props;
  const shown = dayWeek(weeks, date, today);
  if (shown === null) {
    const problem = weeks ? dateProblem(weeks, date, today) : null;
    return problem === null ? (
      <MatchupTop>{props.periodControl}</MatchupTop>
    ) : (
      <NoBoard periodControl={props.periodControl} message={problem} />
    );
  }
  return (
    <MatchupDayBoard
      key={`${date}|${selection.opponent}`}
      leagueKey={selection.leagueKey}
      teamKey={selection.teamKey}
      date={date}
      scope={shown.scope}
      totalsTitle={shown.totalsTitle}
      isToday={date === today}
      dateLabel={boardDateLabel(date, today)}
      now={props.now}
      onPickLeague={props.onPickLeague}
      onOpenPlayer={props.onOpenPlayer}
      openPlayer={props.openPlayer}
      showPanel={props.showPanel}
      dayBar={props.periodControl}
      pickedOpponent={selection.opponent}
      onPickOpponent={props.onPickOpponent}
    />
  );
}

/**
 * Matchup: one day's board or one week's, under the period control. The day,
 * week and a picked opponent are all in the URL, so stepping keeps the opponent.
 */
export function MatchupScreen({ selection, onPickLeague }: MatchupScreenProps) {
  const now = useNow();
  const today = nbaDateOf(now);
  const [, navigate] = useLocation();
  const weeks = useWeeks(selection.leagueKey);
  const date = shownDate(selection.day, today);
  const [openPlayer, setOpenPlayer] = useState<DailyPlayer | null>(null);
  const breakpoint = useBreakpoint();
  const view: ViewProps = {
    selection,
    weeks: weeks.data?.weeks,
    today,
    now,
    onPickLeague,
    periodControl: (
      <DatasetState query={weeks} onPickLeague={onPickLeague} loading={<PeriodLoading />}>
        {(data) => <PeriodControl selection={selection} weeks={data.weeks} today={today} />}
      </DatasetState>
    ),
    onPickOpponent: (teamKey) => navigate(selectionPath({ ...selection, opponent: teamKey })),
  };
  return (
    <div>
      {date !== null ? (
        <DayView
          {...view}
          date={date}
          openPlayer={openPlayer}
          onOpenPlayer={setOpenPlayer}
          showPanel={breakpoint === "lg"}
        />
      ) : view.weeks ? (
        <WeekView {...view} weeks={view.weeks} />
      ) : (
        <MatchupTop>{view.periodControl}</MatchupTop>
      )}
      {/* From lg the day board shows the details in its panel instead. */}
      <PlayerDetailSheet
        leagueKey={selection.leagueKey}
        player={breakpoint === "lg" ? null : openPlayer}
        side={breakpoint === "phone" ? "bottom" : "right"}
        viewDate={date ?? today}
        onClose={() => setOpenPlayer(null)}
        onPickLeague={onPickLeague}
      />
    </div>
  );
}
