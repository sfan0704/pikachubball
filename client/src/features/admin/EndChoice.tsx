import { useId } from "react";
import { cn } from "@/lib/utils";
import { END_OF_SEASON, endOfEasternDay, longDate } from "./people-model";

/** How a grant ends: the season default, a picked date, or never. */
export type EndKind = "season" | "date" | "none";

/** What the end-date choice holds. */
export interface EndValue {
  readonly kind: EndKind;
  /** The picked US Eastern date, "2027-03-01"; used when kind is "date". */
  readonly date: string;
}

/** The ISO time a choice ends at, null for no end; null too for a date not yet picked. */
export function endsAtOf(value: EndValue): string | null {
  if (value.kind === "none") {
    return null;
  }
  return endOfEasternDay(value.kind === "season" ? END_OF_SEASON : value.date);
}

/** Whether the choice can be saved: a picked date must be filled in and after today. */
export function endIsValid(value: EndValue, today: string): boolean {
  return value.kind !== "date" || (value.date !== "" && value.date > today);
}

const RADIO =
  "size-5 accent-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

/** The Ends radio group of the grant and change-end sheets. */
export function EndChoice({
  value,
  onChange,
  today,
}: {
  value: EndValue;
  onChange: (value: EndValue) => void;
  /** Today's US Eastern date; a picked date must be later. */
  today: string;
}) {
  const name = useId();
  const dateId = useId();
  const choices: ReadonlyArray<{ kind: EndKind; label: string }> = [
    { kind: "season", label: `End of season · ${longDate(endOfEasternDay(END_OF_SEASON))}` },
    { kind: "date", label: "Pick a date" },
    { kind: "none", label: "No end" },
  ];
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm text-muted-foreground">Ends</legend>
      {choices.map((choice) => (
        <label key={choice.kind} className="flex min-h-8 items-center gap-3 text-sm">
          <input
            type="radio"
            name={name}
            className={RADIO}
            checked={value.kind === choice.kind}
            onChange={() => onChange({ ...value, kind: choice.kind })}
          />
          {choice.label}
        </label>
      ))}
      {value.kind === "date" && (
        <div className="pl-8">
          <label htmlFor={dateId} className="sr-only">
            End date
          </label>
          <input
            id={dateId}
            type="date"
            min={today}
            value={value.date}
            onChange={(event) => onChange({ ...value, date: event.target.value })}
            className={cn(
              "min-h-11 w-full rounded-[10px] border border-input bg-background px-3 text-sm",
              "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            )}
          />
        </div>
      )}
    </fieldset>
  );
}
