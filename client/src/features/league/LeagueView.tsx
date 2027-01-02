import { lazy, Suspense, type ReactNode } from "react";
import type { UserLeague } from "@shared/api/leagues";
import { nbaDateOf } from "@shared/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { useLeagueScope, useRetryFailedLeagueTables } from "@/api/hooks";
import { useWeeks } from "@/api/daily-stats-hooks";
import { weekFor, weekLabel } from "@/features/daily-stats/week-board";
import { shownDate, weekOfDate } from "@/features/daily-stats/matchup-period";
import { ShellSlot } from "@/features/shell/shell-slots";
import { selectionPath, type Selection } from "./selection";
import { TableBoundary } from "./TableBoundary";
import { useNow } from "./useNow";
import { PeriodRow } from "./PeriodRow";
import { optionFor, scopeOptions } from "./scope-options";
import { LeagueSwitcher } from "./LeagueSwitcher";
import type { Screen } from "./screens";
import { ScreenNav } from "@/features/daily-stats/ScreenNav";

// Each screen loads when first opened.
const MatchupScreen = lazy(() =>
  import("@/features/daily-stats/MatchupScreen").then((m) => ({ default: m.MatchupScreen }))
);
const PlayersScreen = lazy(() =>
  import("@/features/daily-stats/PlayersScreen").then((m) => ({ default: m.PlayersScreen }))
);
const LeagueBoard = lazy(() =>
  import("@/features/daily-stats/LeagueBoard").then((m) => ({ default: m.LeagueBoard }))
);
const AnalyticsScreen = lazy(() =>
  import("@/features/report/AnalyticsScreen").then((m) => ({ default: m.AnalyticsScreen }))
);

interface LeagueViewProps {
  selection: Selection;
  leagues: readonly UserLeague[];
  league: UserLeague;
  /** The screens the server has wired; the navigation shows when there is more than one. */
  screens: readonly Screen[];
  onSelect: (change: Partial<Selection>) => void;
  onPickLeague: () => void;
}

function Loading({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div role="status" aria-label="Loading">
          <Skeleton className="h-64 w-full" />
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

interface LeagueScreenProps extends Omit<LeagueViewProps, "league" | "screens"> {
  query: ReturnType<typeof useLeagueScope>;
  /** The signed-in user's team in this league, which the board always ranks against. */
  myTeamKey: string;
}

/** League: the period row, then the League board for that period, in the view the URL names. */
function LeagueScreen({ selection, onSelect, onPickLeague, query, myTeamKey }: LeagueScreenProps) {
  const now = useNow();
  const weeks = useWeeks(selection.leagueKey);
  const retryFailedTables = useRetryFailedLeagueTables(selection.leagueKey);
  const options = scopeOptions(query.data?.settings.currentWeek ?? null, weeks.data?.weeks);
  const period = optionFor(selection.scope, options);
  return (
    <div className="space-y-3">
      <ShellSlot name="context">{period.label}</ShellSlot>
      <PeriodRow
        options={options}
        period={period}
        onSelect={onSelect}
        explained={
          query.data ? { table: query.data, leagueKey: selection.leagueKey, myTeamKey } : null
        }
      />
      <TableBoundary
        query={query}
        now={now}
        onPickLeague={onPickLeague}
        onRetry={() => void retryFailedTables()}
      >
        {(table) => (
          <Loading>
            <LeagueBoard
              table={table}
              leagueKey={selection.leagueKey}
              myTeamKey={myTeamKey}
              periodLabel={period.label}
              board={selection.board}
              boardHref={(board) => selectionPath({ ...selection, board })}
              onBoard={(board) => onSelect({ board })}
              tableFailed={query.error !== null}
              onPickLeague={onPickLeague}
            />
          </Loading>
        )}
      </TableBoundary>
    </div>
  );
}

/**
 * The header's period for Matchup, Players and Analytics: the week shown, as "Week 3 ·
 * Nov 2–8". A Matchup day shows the week holding that day.
 */
function WeekContext({ selection }: { selection: Selection }) {
  const today = nbaDateOf(useNow());
  const weeks = useWeeks(selection.leagueKey).data?.weeks;
  const date = selection.screen === "matchup" ? shownDate(selection.day, today) : today;
  const week = !weeks
    ? undefined
    : date === null
      ? weekFor(weeks, selection.scope, today)
      : weekOfDate(weeks, date);
  return week ? <ShellSlot name="context">{weekLabel(week)}</ShellSlot> : null;
}

/** The chosen screen: Matchup, Players, League or Analytics. */
function ScreenBody(props: LeagueScreenProps) {
  const { selection, onPickLeague } = props;
  if (selection.screen === "matchup") {
    return (
      <Loading>
        <WeekContext selection={selection} />
        <MatchupScreen selection={selection} onPickLeague={onPickLeague} />
      </Loading>
    );
  }
  if (selection.screen === "players") {
    return (
      <Loading>
        <WeekContext selection={selection} />
        <PlayersScreen leagueKey={selection.leagueKey} onPickLeague={onPickLeague} />
      </Loading>
    );
  }
  if (selection.screen === "analytics") {
    return (
      <Loading>
        <WeekContext selection={selection} />
        {/* A new league or team starts afresh: its own punts, and no last report while it loads. */}
        <AnalyticsScreen
          key={`${selection.leagueKey}/${selection.teamKey}`}
          selection={selection}
          onPickLeague={onPickLeague}
        />
      </Loading>
    );
  }
  return <LeagueScreen {...props} />;
}

/** The selected league: its name in the header, the chosen screen, and the screen tabs. */
export function LeagueView({ league, screens, ...rest }: LeagueViewProps) {
  const { selection, leagues, onSelect } = rest;
  const query = useLeagueScope(selection.leagueKey, selection.scope);
  return (
    <>
      <ShellSlot name="league">
        <LeagueSwitcher
          league={league}
          leagues={leagues}
          onPick={(leagueKey) => onSelect({ leagueKey })}
        />
      </ShellSlot>
      <div className="space-y-4">
        {/* A new league starts afresh: no Players cursor or pick, Matchup or League
            selection carried over from the previous league's screen state. */}
        <ScreenBody key={selection.leagueKey} {...rest} query={query} myTeamKey={league.teamKey} />
      </div>
      {screens.length > 1 && <ScreenNav selection={selection} screens={screens} />}
    </>
  );
}
