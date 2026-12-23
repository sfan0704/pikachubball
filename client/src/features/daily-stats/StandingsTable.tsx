import { useMemo, useRef, type MouseEvent, type ReactNode, type Ref } from "react";
import type { TeamTable } from "@shared/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorScreen } from "@/features/league/ErrorScreen";
import type { StandingsSort } from "@/features/league/league-board-state";
import { cn } from "@/lib/utils";
import { luckText, ordinal, standingsRows, type StandingsRow } from "./league-standings-model";
import { CARD_HEADING_CLASS, PICKED_ROW_CLASS, pickedState, useKeepInView } from "./league-wide";
import { BADGE_TONE_CLASS, rankText } from "./rank-tone";
import { useLeagueAllPlay, type AllPlayState } from "./useLeagueAllPlay";

interface StandingsTableProps {
  table: TeamTable;
  leagueKey: string;
  myTeamKey: string;
  sort: StandingsSort;
  /** The team outlined as picked on a wide screen; null on a phone. */
  pickedTeamKey: string | null;
  /** The card's heading where no Standings | Categories bar names it; null on a phone. */
  heading: string | null;
  onSort: (sort: StandingsSort) => void;
  onOpenTeam: (teamKey: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPickLeague: () => void;
  /** Whether the period's own table already shows a failed refresh, which then speaks for the weeks too. */
  tableFailed: boolean;
}

/** The sortable columns. Places sort best first (ascending); luck sorts luckiest first. */
const COLUMNS: readonly {
  sort: StandingsSort;
  label: string;
  order: "ascending" | "descending";
}[] = [
  { sort: "record", label: "W–L–T", order: "ascending" },
  { sort: "all-play", label: "All-play", order: "ascending" },
  { sort: "per-game", label: "Per game", order: "ascending" },
  { sort: "luck", label: "Luck", order: "descending" },
];

const HEAD_CLASS = "h-9 text-[10px] font-bold text-[#4B5563] dark:text-muted-foreground";

function SortHeader({
  column,
  active,
  onSort,
}: {
  column: (typeof COLUMNS)[number];
  active: boolean;
  onSort: () => void;
}) {
  return (
    <th scope="col" aria-sort={active ? column.order : "none"} className={cn(HEAD_CLASS, "px-0")}>
      <button
        type="button"
        onClick={onSort}
        className={cn(
          "min-h-8 w-full rounded-[6px] text-right focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
          active && "text-[#15181D] underline underline-offset-[3px] dark:text-foreground"
        )}
      >
        {column.label}
      </button>
    </th>
  );
}

/** What an all-play column shows while all-play loads or after it failed. */
function Pending({ failed }: { failed: boolean }) {
  return failed ? <span>—</span> : <Skeleton className="ml-auto h-4 w-7" aria-hidden="true" />;
}

function luckCell(luck: number | null): string {
  return luck === null ? "—" : luckText(luck);
}

/** A place from all-play as an ordinal badge, toned like the official place. */
function PlaceCell({
  place,
  tone,
  known,
  pending,
  testId,
}: {
  place: number | null;
  tone: StandingsRow["allPlayTone"];
  known: boolean;
  pending: ReactNode;
  testId: string;
}) {
  return (
    <td className="text-right" data-testid={testId}>
      {known ? (
        <span
          className={cn("rounded-[6px] px-1.5 py-0.5 text-xs font-bold", BADGE_TONE_CLASS[tone])}
        >
          {place === null ? "—" : ordinal(place)}
        </span>
      ) : (
        pending
      )}
    </td>
  );
}

/** The all-play and per-game places and luck, which wait for all-play and give way to its error. */
function AllPlayCells({ row, allPlay }: { row: StandingsRow; allPlay: AllPlayState }) {
  if (row.skipped) {
    return (
      <td
        colSpan={3}
        className="text-center text-xs text-[#6B7280] dark:text-muted-foreground"
        data-testid="row-skipped"
      >
        Skipped
      </td>
    );
  }
  const known = allPlay.period !== null;
  const pending = <Pending failed={allPlay.error !== null} />;
  return (
    <>
      <PlaceCell
        place={row.allPlayRank}
        tone={row.allPlayTone}
        known={known}
        pending={pending}
        testId="row-all-play"
      />
      <PlaceCell
        place={row.perGameRank}
        tone={row.perGameTone}
        known={known}
        pending={pending}
        testId="row-per-game"
      />
      <td
        className={cn(
          "text-right text-xs tabular-nums text-[#4B5563] dark:text-muted-foreground",
          row.luck !== null &&
            Math.abs(row.luck) >= 2 &&
            "font-extrabold text-[#15181D] dark:text-foreground"
        )}
        data-testid="row-luck"
      >
        {known ? luckCell(row.luck) : pending}
      </td>
    </>
  );
}

function Row({
  row,
  allPlay,
  picked,
  rowRef,
  onOpen,
}: {
  row: StandingsRow;
  allPlay: AllPlayState;
  picked: boolean | undefined;
  rowRef: Ref<HTMLTableRowElement> | undefined;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <tr
      ref={rowRef}
      aria-selected={picked}
      className={cn(
        "border-t border-[#F1F2F4] dark:border-border",
        row.isMine && "bg-[#FFFBEB] dark:bg-amber-950/40",
        picked && PICKED_ROW_CLASS
      )}
      data-testid={`standings-row-${row.teamKey}`}
    >
      <td className="py-1 text-center">
        <span
          className={cn(
            "block rounded-[6px] py-[3px] text-sm font-extrabold",
            BADGE_TONE_CLASS[row.tone]
          )}
          data-testid="row-rank"
        >
          {rankText(row.rank)}
        </span>
      </td>
      <th scope="row" className="min-w-0 p-0 text-left font-semibold">
        <button
          type="button"
          onClick={onOpen}
          data-testid={`row-ranking-${row.teamKey}`}
          title={row.teamName}
          className="relative block min-h-11 w-full truncate rounded-[6px] px-1 text-left text-[13px] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {row.teamName}
          {row.isMine && <span className="sr-only"> (you)</span>}
        </button>
      </th>
      <td
        className="whitespace-nowrap text-right text-[12.5px] font-bold tabular-nums"
        data-testid="row-record"
      >
        {row.record}
      </td>
      <AllPlayCells row={row} allPlay={allPlay} />
    </tr>
  );
}

function Head({ sort, onSort }: { sort: StandingsSort; onSort: (sort: StandingsSort) => void }) {
  return (
    <>
      <colgroup>
        <col className="w-6" />
        <col />
        <col className="w-[62px]" />
        <col className="w-[54px]" />
        <col className="w-[58px]" />
        <col className="w-11" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col" className={cn(HEAD_CLASS, "text-center")}>
            #
          </th>
          <th scope="col" className={cn(HEAD_CLASS, "px-1 text-left")}>
            Team
          </th>
          {COLUMNS.map((column) => (
            <SortHeader
              key={column.sort}
              column={column}
              active={column.sort === sort}
              onSort={() => onSort(column.sort)}
            />
          ))}
        </tr>
      </thead>
    </>
  );
}

/**
 * Standings: every team in official order (record win %, a tie as half) with
 * its W–L–T, all-play and per-game places and luck. Each of those headers sorts by it.
 */
export function StandingsTable({
  table,
  leagueKey,
  myTeamKey,
  sort,
  pickedTeamKey,
  heading,
  onSort,
  onOpenTeam,
  onPickLeague,
  tableFailed,
}: StandingsTableProps) {
  const pickedRow = useRef<HTMLTableRowElement>(null);
  useKeepInView(pickedRow, sort);
  const allPlay = useLeagueAllPlay(table, leagueKey);
  const rows = useMemo(
    () => standingsRows(table, myTeamKey, allPlay.period, sort),
    [table, myTeamKey, allPlay.period, sort]
  );
  return (
    <section
      className="rounded-2xl border border-[#E2E5EA] bg-white px-3 pb-1 pt-0.5 dark:border-border dark:bg-card"
      data-testid="card-league-standings"
    >
      {heading !== null && <h2 className={CARD_HEADING_CLASS}>{heading}</h2>}
      {allPlay.error && !tableFailed && (
        <ErrorScreen
          inline
          error={allPlay.error}
          onRetry={allPlay.retry}
          onPickLeague={onPickLeague}
        />
      )}
      <table className="w-full table-fixed border-collapse" aria-label="Standings">
        <Head sort={sort} onSort={onSort} />
        <tbody>
          {rows.map((row) => (
            <Row
              key={row.teamKey}
              row={row}
              allPlay={allPlay}
              picked={pickedState(pickedTeamKey, row.teamKey)}
              rowRef={row.teamKey === pickedTeamKey ? pickedRow : undefined}
              onOpen={(event) => onOpenTeam(row.teamKey, event)}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}
