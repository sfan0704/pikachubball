import type { ReactNode } from "react";
import type { CategoryDiffView, WeekDiffView } from "@shared/api/daily-report";
import type { LeagueCategory } from "@shared/domain";
import { UNAVAILABLE } from "@/features/league/categories";
import { cn } from "@/lib/utils";
import { NameCell } from "./NameCell";
import { categoryColumns, differenceText, type ReportColumn } from "./report-columns";
import { ReportCard, ReportHeading } from "./ReportCard";
import { ShadeCell } from "./ShadeCell";
import { StatTable, type StatRow } from "./StatTable";

type Result = CategoryDiffView["result"];

const TONES = { win: "good", loss: "bad", tie: "neutral", unavailable: "neutral" } as const;
const SPOKEN = { win: "ahead", loss: "behind", tie: "level", unavailable: "" } as const;

/** "6–7–0": categories won, lost and tied. */
export function scoreText(results: readonly Result[]): string {
  return (["win", "loss", "tie"] as const)
    .map((result) => results.filter((other) => other === result).length)
    .join("–");
}

const DIFF_CELL = "text-xs md:text-[0.8125rem]";

/** A total: filled, dark once the games left rarely turn it. */
function FilledCell({
  value,
  result,
  decided = false,
  column,
}: {
  value: number | null;
  result: Result;
  decided?: boolean;
  column: ReportColumn;
}) {
  return (
    <ShadeCell
      shade={value === null ? 0 : decided ? 2 : 1}
      tone={TONES[result]}
      spoken={decided ? `${SPOKEN[result]}, likely decided` : SPOKEN[result]}
      className={DIFF_CELL}
    >
      {differenceText(value, column, 1)}
    </ShadeCell>
  );
}

/** A part of a total: colored text, by whether it helps. */
function PartCell({ value, column }: { value: number | null; column: ReportColumn }) {
  const helps = (value ?? 0) > 0 === column.higherWins;
  return (
    <ShadeCell
      className={cn(
        DIFF_CELL,
        "font-semibold",
        value !== null &&
          value !== 0 &&
          (helps ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400")
      )}
    >
      {differenceText(value, column, 1)}
    </ShadeCell>
  );
}

function RowName({ detail, children }: { detail: string; children: string }) {
  return (
    <span className="block pl-0.5 font-medium tracking-tight md:pl-2.5 md:tracking-normal">
      <NameCell
        name={children}
        detail={
          <span className="whitespace-nowrap text-[0.6875rem] font-normal text-muted-foreground md:text-xs">
            {detail}
          </span>
        }
      />
    </span>
  );
}

function sidesText({ mine, theirs }: WeekDiffView["gamesPlayed"]): string {
  return `${mine ?? UNAVAILABLE} vs ${theirs ?? UNAVAILABLE}`;
}

function Score({ label, results }: { label: string; results: readonly Result[] }) {
  return (
    <>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-[0.9375rem] font-extrabold">{scoreText(results)}</span>
    </>
  );
}

interface WeekDiffCardProps {
  opponent: string;
  diff: WeekDiffView;
  categories: readonly LeagueCategory[];
}

/** "Diff vs Team 8": the difference in each category now, what it comes from, and where it is heading. */
export function WeekDiffCard({ opponent, diff, categories }: WeekDiffCardProps) {
  const title = `Diff vs ${opponent}`;
  const columns = categoryColumns(categories).filter(({ statId }) => statId in diff.categories);
  const row = (
    key: string,
    name: ReactNode,
    cell: (of: CategoryDiffView, column: ReportColumn) => ReactNode
  ): StatRow => ({
    key,
    name,
    cells: columns.map((column) => cell(diff.categories[column.statId], column)),
    marked: columns.map(() => true),
  });
  const part = (key: "fromGames" | "fromPlay" | "toCome", name: string, detail: string) =>
    row(key, <RowName detail={detail}>{name}</RowName>, (of, column) => (
      <PartCell value={of[key]} column={column} />
    ));
  const results = (key: "result" | "finalResult") =>
    columns.map(({ statId }) => diff.categories[statId][key]);
  return (
    <ReportCard label={title} className="flex flex-col gap-1.5">
      <ReportHeading>{title}</ReportHeading>
      <StatTable
        label={title}
        columns={columns}
        testId="week-diff"
        groups={[
          {
            key: "now",
            heading: <Score label="Score now" results={results("result")} />,
            rows: [
              row("total", <NameCell name="Total diff" />, (of, column) => (
                <FilledCell value={of.total} result={of.result} column={column} />
              )),
              part("fromGames", "Games played", sidesText(diff.gamesPlayed)),
              part("fromPlay", "Player perf", "vs 30-day avg"),
            ],
          },
          {
            key: "final",
            heading: <Score label="Predicted final" results={results("finalResult")} />,
            rows: [
              part("toCome", "Games left", sidesText(diff.gamesLeft)),
              row("final", <NameCell name="Final diff" />, (of, column) => (
                <FilledCell
                  value={of.final}
                  result={of.finalResult}
                  decided={of.decided}
                  column={column}
                />
              )),
            ],
          },
        ]}
      />
    </ReportCard>
  );
}
