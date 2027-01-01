import { ChevronDown } from "lucide-react";
import type { WeekOrder } from "@shared/api/daily-report";
import { UNAVAILABLE } from "@/features/league/categories";
import { addSteps, tighterLimit, winsText, type AddStep } from "./streaming-text";
import type { WeekReport } from "./week-report";

const leftText = (left: number | null | undefined) =>
  left === null ? "no limit" : (left ?? UNAVAILABLE);

/** "2 adds left this week (Team 8: 4)", by the limit that runs out first; "—" for one that couldn't be read. */
export function AddsLeft({ report: { addsLeft, score } }: { report: WeekReport }) {
  const { left, period } = tighterLimit(addsLeft.mine);
  return (
    <p className="text-xs md:ml-auto" data-testid="adds-left">
      {left === null ? (
        "No add limit"
      ) : (
        <>
          <b className="font-bold">{left ?? UNAVAILABLE}</b> {left === 1 ? "add" : "adds"} left this{" "}
          {period}
        </>
      )}
      {addsLeft.theirs !== null && score.opponent !== null && (
        <span className="text-muted-foreground">
          {" "}
          ({score.opponent.teamName}: {leftText(tighterLimit(addsLeft.theirs).left)})
        </span>
      )}
    </p>
  );
}

/** What each add brings over one fewer. */
function StepsTable({ steps }: { steps: readonly AddStep[] }) {
  return (
    <table className="mt-2 w-full tabular-nums md:w-80">
      <thead>
        <tr className="text-right text-muted-foreground">
          <th scope="col" className="pb-1 text-left font-medium">
            Adds used
          </th>
          <th scope="col" className="pb-1 font-medium">
            This add brings
          </th>
          <th scope="col" className="pb-1 font-medium">
            Total
          </th>
        </tr>
      </thead>
      <tbody>
        {steps.map(({ label, brings, total }) => (
          <tr key={label} className="border-t text-right">
            <th scope="row" className="py-1.5 text-left font-medium">
              {label}
            </th>
            <td className="py-1.5">{winsText(brings)}</td>
            <td className="py-1.5 font-semibold">{winsText(total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "1 add +0.36 · 2 adds +0.44": the most one spot can bring, which opens to what each add brings. */
export function AddsSummary({ order }: { order: Extract<WeekOrder, { kind: "streaming" }> }) {
  const steps = addSteps(order.winsByAdds);
  if (order.hypothetical) {
    return (
      <p className="text-xs leading-normal" data-testid="adds-summary">
        <span className="text-muted-foreground">If you had one add: </span>
        <b className="font-bold">{winsText(steps[0].total)}</b>
      </p>
    );
  }
  const line = (
    <>
      <span className="block text-muted-foreground md:inline">
        Most category wins from one spot:{" "}
      </span>
      {steps.map(({ label, total }, at) => (
        <span key={label}>
          {at > 0 && " "}
          <span className="whitespace-nowrap">
            {at > 0 && "· "}
            {label} {label === "1" ? "add" : "adds"} <b className="font-bold">{winsText(total)}</b>
          </span>
        </span>
      ))}
    </>
  );
  if (steps.length === 1) {
    return (
      <p className="text-xs leading-normal" data-testid="adds-summary">
        {line}
      </p>
    );
  }
  return (
    <details className="group text-xs leading-normal" data-testid="adds-summary">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:justify-start [&::-webkit-details-marker]:hidden">
        <span>{line}</span>
        <ChevronDown
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <StepsTable steps={steps} />
    </details>
  );
}
