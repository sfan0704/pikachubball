import { cn } from "@/lib/utils";
import { STATUS_LABELS, type AccessStatus } from "./people-model";

const TONE: Readonly<Record<AccessStatus, string>> = {
  active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  ended: "bg-muted text-foreground/75",
  "agent-no-access": "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
  none: "",
};

/** The person's access as a small coloured badge; nothing for "none". */
export function AccessBadge({ status }: { status: AccessStatus }) {
  const label = STATUS_LABELS[status];
  if (label === null) {
    return null;
  }
  return (
    <span
      data-testid="access-badge"
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONE[status]
      )}
    >
      {label}
    </span>
  );
}

/** The tick box every People row and the select-all header use. */
export const CHECKBOX =
  "size-5 shrink-0 cursor-pointer accent-primary disabled:cursor-default focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
