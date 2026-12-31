import type { ReactNode } from "react";
import { shortName } from "@/features/daily-stats/matchup-board";

/** "R. Castell" as shown, with the full name for screen readers. */
export function PlayerName({ name }: { name: string }) {
  const shown = shortName(name);
  return shown === name ? (
    <>{name}</>
  ) : (
    <>
      <span aria-hidden>{shown}</span>
      <span className="sr-only">{name}</span>
    </>
  );
}

/** A row's name with something about it: under the name on a phone, beside it from the md breakpoint. */
export function NameCell({ name, detail }: { name: ReactNode; detail?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-col justify-center text-[0.8125rem] leading-tight md:flex-row md:items-center md:justify-start md:gap-2.5">
      <span className="min-w-0 truncate">{name}</span>
      {detail}
    </span>
  );
}
