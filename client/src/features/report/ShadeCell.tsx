import type { ReactNode } from "react";
import type { Shade } from "@shared/domain";
import { cn } from "@/lib/utils";

/** Good or bad for the team, or neither: more shots can help or hurt. */
export type Tone = "good" | "bad" | "neutral";

const SHADES: Readonly<Record<Tone, Readonly<Record<1 | 2, string>>>> = {
  good: {
    1: "bg-[#DCFCE7] text-[#15803D] dark:bg-green-950 dark:text-green-300",
    2: "bg-[#86EFAC] text-[#14532D] dark:bg-green-700 dark:text-green-50",
  },
  bad: {
    1: "bg-[#FEE2E2] text-[#B91C1C] dark:bg-red-950 dark:text-red-300",
    2: "bg-[#FCA5A5] text-[#7F1D1D] dark:bg-red-700 dark:text-red-50",
  },
  neutral: {
    1: "bg-[#E5E7EB] text-foreground dark:bg-[#2B303A]",
    2: "bg-[#C3C8D0] text-foreground dark:bg-[#4B5563]",
  },
};

/** The background and text of a shaded cell; an unshaded one has none. */
export function shadeClass(tone: Tone, shade: Shade): string {
  return shade === 0 ? "" : cn(SHADES[tone][shade], shade === 2 ? "font-bold" : "font-semibold");
}

/** One value of a table, colored by its shade. `spoken` says in words what the color does. */
export function ShadeCell({
  shade = 0,
  tone = "neutral",
  spoken,
  className,
  children,
}: {
  shade?: Shade;
  tone?: Tone;
  spoken?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "flex h-8 items-center justify-center whitespace-nowrap rounded-md text-[0.8125rem]",
        shadeClass(tone, shade),
        className
      )}
    >
      {children}
      {shade > 0 && spoken !== undefined && <span className="sr-only">, {spoken}</span>}
    </span>
  );
}

/** A percentage over its attempts, each colored by its own shade. */
export function StackedCell({ children }: { children: ReactNode }) {
  return <span className="flex h-8 flex-col gap-px">{children}</span>;
}

/** One half of a stacked cell. */
export const STACKED = "h-auto min-h-0 flex-1 text-[0.71875rem] leading-none";
