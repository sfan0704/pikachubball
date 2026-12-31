import { cn } from "@/lib/utils";

/** The box of a select, search or stepper in a screen's top controls: one height, corner and border everywhere. */
export const CONTROL_BOX_CLASS =
  "h-9.5 rounded-[10px] border border-[#D1D5DB] bg-white dark:border-input dark:bg-background";

/** The track behind a segmented control, as tall as a control box. */
export const SEGMENT_TRACK_CLASS =
  "flex w-full gap-0.5 rounded-[10px] bg-[#E5E7EB] p-[3px] dark:bg-muted";

/** One choice in a segmented control, link or button alike. */
export function segmentClass(current: boolean): string {
  return cn(
    "min-h-8 rounded-md text-xs font-semibold",
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
    current
      ? "bg-white text-[#111827] shadow-[0_1px_2px_rgba(0,0,0,0.12)] dark:bg-background dark:text-foreground"
      : "text-[#374151] hover:text-[#111827] dark:text-muted-foreground dark:hover:text-foreground"
  );
}
