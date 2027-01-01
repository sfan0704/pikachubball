import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ReportColumn } from "./report-columns";

/** One row: who or what it is about, then a cell for each column. */
export interface StatRow {
  readonly key: string;
  readonly name: ReactNode;
  readonly cells: readonly ReactNode[];
  /** Which cells are worth swiping to; an arrow says when one is off screen. */
  readonly marked: readonly boolean[];
}

/** Rows under a heading of their own; the first group may have none. */
export interface StatRowGroup {
  readonly key: string;
  readonly heading?: ReactNode;
  readonly rows: readonly StatRow[];
}

// The table reaches past the card's padding on a phone, where six columns then fit; the names keep the padding.
const NAME_WIDTH = "w-[98px] min-w-[98px] max-w-[98px] pl-2 md:w-[13.5rem] md:max-w-none md:pl-0";
const CORNER = "pb-1 align-bottom text-[0.65625rem] leading-tight text-muted-foreground";
const STICKY = "sticky left-0 z-10 bg-card text-left";

/** The first column past the right edge; every column shows until the table is measured. */
function useFirstHidden(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [firstHidden, setFirstHidden] = useState(count);
  const measure = useCallback(() => {
    const box = ref.current;
    if (box === null || box.scrollWidth <= box.clientWidth) {
      setFirstHidden(count);
      return;
    }
    const edge = box.scrollLeft + box.clientWidth;
    const columns = [...box.querySelectorAll<HTMLElement>("thead [data-column]")];
    const hidden = columns.findIndex((column) => column.offsetLeft + column.offsetWidth / 2 > edge);
    setFirstHidden(hidden === -1 ? count : hidden);
  }, [count]);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);
  const showMore = () => {
    const box = ref.current;
    box?.scrollTo({ left: box.scrollWidth, behavior: "smooth" });
  };
  return { ref, firstHidden, measure, showMore };
}

function ColumnHeading({
  column,
  attempts,
  struck,
}: {
  column: ReportColumn;
  attempts: boolean;
  struck: boolean;
}) {
  return (
    <th
      scope="col"
      data-column
      className="min-w-[39px] px-[1.5px] pb-1 align-bottom text-[0.65625rem] font-semibold leading-tight text-muted-foreground"
    >
      <span className={cn(struck && "line-through")}>
        {column.label}
        {attempts && column.attempts !== null && (
          <span className="block text-[0.59375rem] font-medium">{column.attempts.label}</span>
        )}
      </span>
      {struck && <span className="sr-only">, punted</span>}
    </th>
  );
}

function LeadRow({
  columns,
  lead: { name, values },
}: Pick<StatTableProps, "columns"> & { lead: NonNullable<StatTableProps["lead"]> }) {
  const line = "border-y py-1.5 text-xs font-semibold";
  return (
    <tr>
      <th scope="row" className={cn(STICKY, NAME_WIDTH, line)}>
        {name}
      </th>
      {columns.map(({ statId }) => (
        <td key={statId} className={cn(line, "text-center")}>
          {values[statId]}
        </td>
      ))}
      <td aria-hidden className="sticky right-0 w-3 min-w-3 border-y bg-card md:hidden" />
    </tr>
  );
}

function GroupHeading({ span, children }: { span: number; children: ReactNode }) {
  return (
    <tr>
      <th scope="rowgroup" colSpan={span} className="border-t pb-1 pt-2.5 text-left">
        <span className="sticky left-0 inline-flex items-baseline gap-2 pl-2 md:pl-0">
          {children}
        </span>
      </th>
    </tr>
  );
}

function Row({
  row,
  firstHidden,
  onMore,
}: {
  row: StatRow;
  firstHidden: number;
  onMore: () => void;
}) {
  return (
    <tr>
      <th scope="row" className={cn(STICKY, NAME_WIDTH, "py-[1.5px] font-semibold md:pr-1")}>
        {row.name}
      </th>
      {row.cells.map((cell, index) => (
        <td key={index} className="p-[1.5px]">
          {cell}
        </td>
      ))}
      {/* A shortcut for touch; the table itself scrolls with the keyboard. */}
      <td aria-hidden className="sticky right-0 z-10 w-3 min-w-3 bg-card md:hidden">
        {row.marked.some((marked, index) => marked && index >= firstHidden) && (
          <button
            type="button"
            tabIndex={-1}
            onClick={onMore}
            className="flex h-8 w-3 items-center justify-center"
            data-testid="more-right"
          >
            <ArrowRight className="size-3.5 shrink-0" />
          </button>
        )}
      </td>
    </tr>
  );
}

interface StatTableProps {
  /** Names the table for screen readers. */
  label: string;
  columns: readonly ReportColumn[];
  groups: readonly StatRowGroup[];
  /** What the numbers are, above the names. */
  corner?: string;
  /** Whether the headings name the attempts under each percentage. */
  attempts?: boolean;
  /** Stat ids of the columns struck through as punted. */
  struck?: readonly string[];
  /** A row under the headings, its values by stat id; a column without one stays empty. */
  lead?: { readonly name: string; readonly values: Readonly<Record<string, string>> };
  testId: string;
}

/** A row per player or line and a column per category. Names stay put while the categories scroll sideways on a phone. */
export function StatTable({
  label,
  columns,
  groups,
  corner,
  attempts = false,
  struck = [],
  lead,
  testId,
}: StatTableProps) {
  const { ref, firstHidden, measure, showMore } = useFirstHidden(columns.length);
  return (
    <div
      ref={ref}
      onScroll={measure}
      role="region"
      aria-label={`${label}, by category`}
      tabIndex={0}
      className="relative -mx-2 overflow-x-auto [scrollbar-width:none] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:mx-0"
    >
      <table
        aria-label={label}
        className="w-full border-separate border-spacing-0 tabular-nums md:table-fixed"
        data-testid={testId}
      >
        <thead>
          <tr>
            <td className={cn(STICKY, NAME_WIDTH, CORNER)}>{corner}</td>
            {columns.map((column) => (
              <ColumnHeading
                key={column.statId}
                column={column}
                attempts={attempts}
                struck={struck.includes(column.statId)}
              />
            ))}
            <td aria-hidden className="sticky right-0 w-3 min-w-3 bg-card md:hidden" />
          </tr>
          {lead !== undefined && <LeadRow columns={columns} lead={lead} />}
        </thead>
        {groups.map(({ key, heading, rows }) => (
          <tbody key={key}>
            {heading !== undefined && (
              <GroupHeading span={columns.length + 1}>{heading}</GroupHeading>
            )}
            {rows.map((row) => (
              <Row key={row.key} row={row} firstHidden={firstHidden} onMore={showMore} />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
