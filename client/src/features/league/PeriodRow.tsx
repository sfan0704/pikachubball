import { LeagueExplanation, type ExplainedLeague } from "@/features/daily-stats/LeagueExplanation";
import { CONTROL_BOX_CLASS } from "@/features/daily-stats/control-style";
import { cn } from "@/lib/utils";
import type { Selection } from "./selection";
import { optionText, type ScopeOption } from "./scope-options";

interface PeriodRowProps {
  /** The periods to choose from, as `scopeOptions` lists them. */
  options: readonly ScopeOption[];
  /** The period shown; added to the list when a shared link names a week beyond it. */
  period: ScopeOption;
  onSelect: (change: Partial<Selection>) => void;
  /** The period's table and the viewer's team for the ⓘ; null while the table loads. */
  explained: ExplainedLeague | null;
}

/** League's one row: the period picker (a plain select, so it works with any keyboard or screen reader) and the ⓘ. */
export function PeriodRow({ options, period, onSelect, explained }: PeriodRowProps) {
  const shownOptions = options.some((option) => option.value === period.value)
    ? options
    : [...options, period];
  const choose = (value: string) =>
    onSelect({ scope: shownOptions.find((option) => option.value === value)?.scope });
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="scope-select" className="sr-only">
        Period
      </label>
      <select
        id="scope-select"
        className={cn(
          CONTROL_BOX_CLASS,
          "min-w-0 flex-1 px-2 text-[0.8125rem] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        )}
        value={period.value}
        onChange={(event) => choose(event.target.value)}
      >
        {shownOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {optionText(option)}
          </option>
        ))}
      </select>
      <LeagueExplanation league={explained} />
    </div>
  );
}
