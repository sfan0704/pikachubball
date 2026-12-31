import { useEffect, useState } from "react";
import type { PlayerListQuery, StatPeriod } from "@shared/api/daily-stats";
import { FIRST_PAGE, type FilledPage, type PageCursor, type TeamSchedule } from "@shared/domain";
import { ClearFiltersButton, FilterFields, PlayersFilters, SegmentBar } from "./PlayersFilters";
import { PlayersToolbar } from "./PlayersToolbar";
import {
  PERIOD_LABELS,
  POOL_LABELS,
  SCHEDULE_LABELS,
  activeFilterCount,
  nbaTeamChoices,
  playerCountText,
  poolStatus,
  weekRangeText,
  type ListedPlayer,
  type PageFilters,
  type PlayerPool,
  type ScheduleFilter,
} from "./players-model";

/** Typing pauses this long before the search goes to Yahoo, so each keystroke isn't a call. */
const SEARCH_DELAY_MS = 300;
const POOLS: readonly PlayerPool[] = ["notOwned", "owned"];
const SCHEDULES: readonly ScheduleFilter[] = ["any", "tonight", "tomorrow", "backToBack"];
const PERIODS: readonly StatPeriod[] = ["season", "last7", "last30"];

function choices<T extends string>(values: readonly T[], labels: Readonly<Record<T, string>>) {
  return values.map((value) => ({ value, label: labels[value] }));
}

/** The search text once typing has paused; blank is no search. */
function useSettledSearch(text: string): string | undefined {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(text), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  const trimmed = settled.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * The Yahoo-side choices (list, position, search) and the page, which resets
 * when any of them or the page filters change. A page starts where the page
 * before it stopped, so Previous goes back through the pages that led here.
 */
export function usePlayerListQuery(filters: PageFilters) {
  const [pool, setPool] = useState<PlayerPool>("notOwned");
  const [position, setPosition] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const search = useSettledSearch(searchText);
  // Paging belongs to one list, position, search and set of filters; any change starts from page 1.
  const listKey = [pool, position ?? "", search ?? "", JSON.stringify(filters)].join("|");
  const [paging, setPaging] = useState<{ listKey: string; cursors: PageCursor[] }>({
    listKey,
    cursors: [],
  });
  const cursors = paging.listKey === listKey ? paging.cursors : [];
  const cursor = cursors[cursors.length - 1] ?? FIRST_PAGE;
  const query: PlayerListQuery = {
    status: poolStatus(pool),
    sort: "actualRank",
    start: cursor.start,
    ...(position === null ? {} : { position }),
    ...(search === undefined ? {} : { search }),
  };
  return {
    pool,
    setPool,
    position,
    setPosition,
    searchText,
    setSearchText,
    query,
    cursor,
    /** True on the first page, where there is no page before. */
    isFirstPage: cursors.length === 0,
    onNext: (next: PageCursor) => setPaging({ listKey, cursors: [...cursors, next] }),
    onPrevious: () => setPaging({ listKey, cursors: cursors.slice(0, -1) }),
  };
}

/** Each NBA team's schedule, and the current scoring week once the weeks arrive. */
export interface TeamSchedules {
  readonly byTeam: ReadonlyMap<string, TeamSchedule>;
  /** The current scoring week; null until the weeks arrive. */
  readonly week: { readonly start: string; readonly end: string } | null;
}

interface PlayersControlsProps {
  list: ReturnType<typeof usePlayerListQuery>;
  filters: PageFilters;
  onFilters: (filters: PageFilters) => void;
  period: StatPeriod;
  onPeriod: (period: StatPeriod) => void;
  schedules: TeamSchedules;
  /** The page shown, once it arrives; the players it read add their teams to the NBA team choices. */
  page: FilledPage<ListedPlayer> | undefined;
  /** From md the filters sit in the toolbar; on a phone they are in the Filters sheet. */
  inToolbar: boolean;
  filtersOpen: boolean;
  onFiltersOpen: (open: boolean) => void;
}

/** The filters' state, choices and Clear, the same for the sheet and the toolbar; Clear leaves the bars alone. */
function filterFields(
  list: ReturnType<typeof usePlayerListQuery>,
  filters: PageFilters,
  onFilters: (filters: PageFilters) => void,
  schedules: TeamSchedules,
  page: FilledPage<ListedPlayer> | undefined
) {
  const { week } = schedules;
  return {
    position: list.position,
    onPosition: list.setPosition,
    filters,
    onFilters,
    nbaTeams: nbaTeamChoices([...schedules.byTeam.keys()], page?.read ?? []),
    weekText: week === null ? null : weekRangeText(week.start, week.end),
    onClear: () => {
      list.setPosition(null);
      onFilters({ ...filters, nbaTeam: null, minGamesLeft: 0 });
    },
  };
}

/**
 * Every Players choice, one state at every width. On a phone: search and the
 * Filters button, then the list, schedule and stats-period bars, with position,
 * NBA team and games left in the Filters sheet. From md the same controls fill
 * rows across the page, with those filters and Clear in them instead of the sheet.
 */
export function PlayersControls({
  list,
  filters,
  onFilters,
  period,
  onPeriod,
  schedules,
  page,
  inToolbar,
  filtersOpen,
  onFiltersOpen,
}: PlayersControlsProps) {
  const fields = filterFields(list, filters, onFilters, schedules, page);
  const shown = page?.rows.length ?? 0;
  return (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
      <PlayersToolbar
        searchText={list.searchText}
        onSearch={list.setSearchText}
        filterCount={activeFilterCount(list.position, filters)}
        onOpenFilters={() => onFiltersOpen(true)}
      />
      <SegmentBar
        label="List"
        choices={choices(POOLS, POOL_LABELS)}
        value={list.pool}
        onChange={list.setPool}
        className="md:flex-[1_1_190px]"
      />
      <SegmentBar
        label="Schedule"
        choices={choices(SCHEDULES, SCHEDULE_LABELS)}
        value={filters.schedule}
        onChange={(schedule) => onFilters({ ...filters, schedule })}
        className="md:flex-[1.6_1_300px]"
      />
      {inToolbar && (
        <div className="flex flex-[1_1_640px] flex-wrap items-center gap-3">
          <FilterFields {...fields} />
          <ClearFiltersButton onClear={fields.onClear} />
        </div>
      )}
      <SegmentBar
        label="Stats"
        choices={choices(PERIODS, PERIOD_LABELS)}
        value={period}
        onChange={onPeriod}
        className="md:flex-[1_1_230px]"
      />
      <PlayersFilters
        open={filtersOpen && !inToolbar}
        onOpenChange={onFiltersOpen}
        showLabel={`Show ${playerCountText(shown)}`}
        {...fields}
      />
    </div>
  );
}
