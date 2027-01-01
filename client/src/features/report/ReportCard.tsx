import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Note } from "./report-text";

/** A section heading in the report. */
export function ReportHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-xs font-bold uppercase tracking-[0.5px] text-foreground/80">{children}</h2>
  );
}

/** One of the report's cards: a region named by its label. */
export function ReportCard({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={cn("min-w-0 rounded-2xl border bg-card p-3.5", className)}
    >
      {children}
    </section>
  );
}

/** Above a view's cards: the days its numbers cover, which games count, and what they compare with. */
export function CoverageLine({
  covers,
  games,
  comparedWith,
}: {
  covers: string;
  games: string | null;
  comparedWith?: string;
}) {
  return (
    <p
      className="flex flex-wrap items-baseline gap-x-2 px-0.5 text-xs text-muted-foreground md:text-[0.8125rem]"
      data-testid="report-coverage"
    >
      <b className="text-[0.9375rem] font-bold text-foreground md:text-base">{covers}</b>{" "}
      {games !== null && <span>{games}</span>}{" "}
      {comparedWith !== undefined && <span className="ml-auto">{comparedWith}</span>}
    </p>
  );
}

/** A finding as one sentence, opening with what it is in bold. */
export function NoteLine({ note }: { note: Note }) {
  return (
    <p className="text-xs leading-normal text-foreground/80">
      <b className="font-bold text-foreground">{note.tag}.</b> {note.text}
    </p>
  );
}

/** One line above the list that says something about the day shown. */
export function DayNotice({ note }: { note: Note }) {
  return (
    <div className="rounded-[10px] border bg-card px-3 py-2.5" role="note">
      <NoteLine note={note} />
    </div>
  );
}

/** A message in place of the report, or of the part that can't be shown. */
export function ReportMessage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card px-5 py-7 text-center" data-testid="report-message">
      <h2 className="text-base font-bold">{title}</h2>
      <p className="mt-2 text-[0.8125rem] leading-normal text-muted-foreground">{children}</p>
    </div>
  );
}
