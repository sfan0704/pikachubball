import { useId } from "react";
import type { UserLeague } from "@shared/api/leagues";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PEOPLE_FILTERS, type PeopleFilter } from "./people-model";

const ALL_LEAGUES = "";

/** The filter chips: All, Has access, and agents connected without access. */
function FilterChips({
  value,
  onChange,
}: {
  value: PeopleFilter;
  onChange: (filter: PeopleFilter) => void;
}) {
  return (
    <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
      {PEOPLE_FILTERS.map((choice) => (
        <button
          key={choice.value}
          type="button"
          aria-pressed={choice.value === value}
          onClick={() => onChange(choice.value)}
          className={cn(
            "min-h-10 rounded-full border px-4 text-sm font-medium whitespace-nowrap",
            "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
            choice.value === value
              ? "border-foreground bg-foreground text-background"
              : "border-border bg-card hover:bg-muted"
          )}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

/** The league picker: everyone, or the people in one of the admin's own leagues. */
function LeaguePicker({
  leagueKey,
  leagues,
  onPick,
}: {
  leagueKey: string | null;
  leagues: readonly UserLeague[];
  onPick: (leagueKey: string | null) => void;
}) {
  const id = useId();
  return (
    <div className="relative min-w-0 md:w-80">
      <label htmlFor={id} className="sr-only">
        League
      </label>
      <select
        id={id}
        data-testid="admin-league-picker"
        value={leagueKey ?? ALL_LEAGUES}
        onChange={(event) => onPick(event.target.value === ALL_LEAGUES ? null : event.target.value)}
        className="min-h-11 w-full rounded-[10px] border border-input bg-background px-3 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value={ALL_LEAGUES}>League: all</option>
        {leagues.map((league) => (
          <option key={league.leagueKey} value={league.leagueKey}>
            League: {league.name}
            {league.season ? ` (${league.season})` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

/** "4 selected" and Grant agent tools; a bar fixed to the bottom on a phone. */
export function GrantBar({
  count,
  onGrant,
  className,
}: {
  count: number;
  onGrant: () => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <span className="text-sm text-muted-foreground" aria-live="polite">
        {count} selected
      </span>
      <Button className="ml-auto h-11 md:ml-0" disabled={count === 0} onClick={onGrant}>
        Grant agent tools
      </Button>
    </div>
  );
}

/** Above the People list: filters and league, and the grant bar when it isn't at the bottom. */
export function PeopleToolbar({
  filter,
  onFilter,
  leagueKey,
  leagues,
  onPickLeague,
  ticked,
  onGrant,
}: {
  filter: PeopleFilter;
  onFilter: (filter: PeopleFilter) => void;
  leagueKey: string | null;
  leagues: readonly UserLeague[];
  onPickLeague: (leagueKey: string | null) => void;
  /** How many are ticked; null on a phone, where the grant bar sits at the bottom. */
  ticked: number | null;
  onGrant: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
      <FilterChips value={filter} onChange={onFilter} />
      <LeaguePicker leagueKey={leagueKey} leagues={leagues} onPick={onPickLeague} />
      {ticked !== null && <GrantBar count={ticked} onGrant={onGrant} className="md:ml-auto" />}
    </div>
  );
}
