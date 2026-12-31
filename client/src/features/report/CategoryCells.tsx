import type { LeagueCategory } from "@shared/domain";
import { categoriesPerRow, categoryLabel } from "@/features/league/categories";
import { TONE_CLASS } from "@/features/daily-stats/PlayerRow";
import type { AverageTone } from "@/features/daily-stats/players-model";
import { cn } from "@/lib/utils";

/** One category's value in a row of the report. */
export interface CategoryCell {
  readonly category: LeagueCategory;
  readonly text: string;
  /** Against the season average; null for no colour. */
  readonly tone: AverageTone;
  /** A category the user punts, struck through. */
  readonly punted: boolean;
}

/**
 * The columns a report row takes from md: who, their game or week, then the
 * categories. The header over the rows uses the same ones.
 */
export const ROW_COLUMNS =
  "md:grid md:grid-cols-[minmax(0,11.875rem)_8.25rem_minmax(0,1fr)] md:items-center md:gap-x-2";

/** Whether one header can name the categories from md; more than one row of them keep their names in the cells. */
function fitsHeader(count: number): boolean {
  return categoriesPerRow(count) === count;
}

const gridStyle = (count: number) => ({
  gridTemplateColumns: `repeat(${categoriesPerRow(count)}, minmax(0, 1fr))`,
});

/** The column names over the rows from md; each cell carries its own name for screen readers. */
export function CategoryHeader({
  second,
  categories,
}: {
  /** What the second column holds, for example "Game". */
  second: string;
  categories: readonly LeagueCategory[];
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "hidden px-3 pb-1 text-[0.625rem] font-bold text-muted-foreground",
        ROW_COLUMNS
      )}
    >
      <span>Player</span>
      <span>{second}</span>
      {fitsHeader(categories.length) && (
        <span className="grid gap-0.5 text-center" style={gridStyle(categories.length)}>
          {categories.map((category) => (
            <span key={category.statId}>{categoryLabel(category)}</span>
          ))}
        </span>
      )}
    </div>
  );
}

/** A player's value in each of the league's categories. */
export function CategoryCells({ cells }: { cells: readonly CategoryCell[] }) {
  return (
    <dl className="grid min-w-0 gap-0.5" style={gridStyle(cells.length)} data-testid="report-cells">
      {cells.map(({ category, text, tone, punted }) => (
        <div
          key={category.statId}
          className="flex min-w-0 flex-col items-center gap-px rounded-md bg-muted/60 py-1 dark:bg-muted/40"
        >
          <dt
            className={cn(
              "text-[0.53125rem] font-bold tracking-[0.2px] text-muted-foreground",
              fitsHeader(cells.length) && "md:sr-only"
            )}
          >
            {categoryLabel(category)}
            {punted && <span className="sr-only">, punted</span>}
          </dt>
          <dd
            className={cn(
              "whitespace-nowrap text-[0.71875rem] tabular-nums",
              tone && TONE_CLASS[tone],
              punted && "text-muted-foreground line-through"
            )}
          >
            {text}
          </dd>
        </div>
      ))}
    </dl>
  );
}
