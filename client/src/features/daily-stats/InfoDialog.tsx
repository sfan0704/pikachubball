import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/** One explained term: a plain sentence, then the viewer's own numbers when they are known. */
export interface InfoTerm {
  readonly term: string;
  readonly text: string;
  readonly yours: string | null;
}

/** The terms an ⓘ explains, one under the other. */
export function InfoTerms({ items }: { items: readonly InfoTerm[] }) {
  return (
    <dl className="divide-y divide-border">
      {items.map((item) => (
        <div key={item.term} className="flex flex-col gap-1 py-2.5" data-testid="explanation-term">
          <dt className="text-sm font-bold">{item.term}</dt>
          <dd className="text-sm leading-relaxed">{item.text}</dd>
          {item.yours && (
            <dd className="text-sm font-semibold tabular-nums text-[#1E3A8A] dark:text-blue-300">
              {item.yours}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

interface InfoDialogProps {
  /** The dialog's title, for example "How to read League". */
  title: string;
  /** What it explains, for screen readers. */
  description: string;
  /** Mounted only while the dialog is open. */
  children: ReactNode;
}

/** The round ⓘ at the right end of a screen's top controls, and the dialog it opens. */
export function InfoDialog({ title, description, children }: InfoDialogProps) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="How to read this"
          className="size-8 shrink-0 rounded-full border border-[#9CA3AF] text-[11px] font-bold text-[#374151] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-foreground"
        >
          i
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pr-10 text-base font-bold">{title}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}
