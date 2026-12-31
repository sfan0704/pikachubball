import type { LeagueCategory } from "@shared/domain";
import { RESULT_NAME, RESULT_TINT } from "@/features/daily-stats/TotalsGrid";
import { categoryLabel, categoryRows } from "@/features/league/categories";
import { cn } from "@/lib/utils";
import { ReportCard, ReportHeading } from "./ReportCard";
import { inPlayText, paceCells, type PaceCell, type WeekReport } from "./week-report";

/** The heading of one category, tinted by who leads at this pace. */
function PaceHeading({ cell, punted }: { cell: PaceCell; punted: boolean }) {
  return (
    <th
      scope="col"
      data-result={cell.result}
      className={cn("h-10 rounded-md p-0 text-[10.5px] font-extrabold", RESULT_TINT[cell.result])}
    >
      {categoryLabel(cell.category)}
      <span className="sr-only">, {RESULT_NAME[cell.result]}</span>
      {punted && <span className="block text-[9px] font-medium leading-none">punt</span>}
    </th>
  );
}

function PaceTeam({
  name,
  values,
}: {
  name: string;
  values: readonly { id: string; text: string }[];
}) {
  return (
    <tr>
      <th
        scope="row"
        title={name}
        className="truncate text-left text-[11px] font-bold text-foreground/80"
      >
        {name}
      </th>
      {values.map(({ id, text }) => (
        <td key={id} className="py-1.5 text-center text-[11px] tabular-nums">
          {text}
        </td>
      ))}
    </tr>
  );
}

function PaceTable({
  row,
  opponent,
  punts,
}: {
  row: readonly PaceCell[];
  opponent: string;
  punts: readonly string[];
}) {
  const values = (side: "mine" | "theirs") =>
    row.map((cell) => ({ id: cell.category.statId, text: cell[side] }));
  return (
    <table className="w-full table-fixed border-separate border-spacing-x-0.5 border-spacing-y-0">
      <thead>
        <tr>
          <td className="w-11" />
          {row.map((cell) => (
            <PaceHeading
              key={cell.category.statId}
              cell={cell}
              punted={punts.includes(cell.category.statId)}
            />
          ))}
        </tr>
      </thead>
      <tbody>
        <PaceTeam name="You" values={values("mine")} />
        <PaceTeam name={opponent} values={values("theirs")} />
      </tbody>
    </table>
  );
}

/** "On pace for": where both teams finish the week at their averages, and what can still change. */
export function PaceCard({
  report,
  categories,
  punts,
}: {
  report: WeekReport;
  categories: readonly LeagueCategory[];
  punts: readonly string[];
}) {
  const { categoriesInPlay, score } = report;
  if (categoriesInPlay === null || score.opponent === null) {
    return null;
  }
  const { teamName } = score.opponent;
  return (
    <ReportCard label="Category pace">
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <ReportHeading>On pace for</ReportHeading>
        <span className="text-[0.6875rem] text-muted-foreground">averages × games left</span>
      </div>
      <div className="space-y-3">
        {categoryRows(paceCells(categoriesInPlay, categories)).map((row) => (
          <PaceTable key={row[0].category.statId} row={row} opponent={teamName} punts={punts} />
        ))}
      </div>
      <p className="mt-2.5 text-xs leading-normal" data-testid="report-in-play">
        {inPlayText(categoriesInPlay, categories)}
      </p>
    </ReportCard>
  );
}
