import { AccessBadge, CHECKBOX } from "./AccessBadge";
import { personDetails, personName } from "./people-model";
import type { PersonRow, PersonRowActions } from "./people-row";

/** The words of a phone row: name and nickname, email, then end, agents and when they joined. */
function RowText({ row }: { row: PersonRow }) {
  const { person } = row;
  return (
    <>
      <span className="block">
        <span className="font-semibold">{personName(person)}</span>
        {person.fantasyName && (
          <span className="text-sm font-semibold text-muted-foreground">
            {" "}
            · {person.fantasyName}
          </span>
        )}
      </span>
      <span className="block text-sm text-muted-foreground">{person.email ?? "no email"}</span>
      <span className="block text-sm text-muted-foreground">
        {personDetails(person, { withEnd: true }).join(" · ")}
      </span>
    </>
  );
}

/** One person on a phone; tapping a person with a grant opens their sheet. */
function ListRow({ row, actions }: { row: PersonRow; actions: PersonRowActions }) {
  const { person } = row;
  const name = personName(person);
  return (
    <li className="flex items-center gap-3 px-4 py-3" data-testid="person-row">
      <input
        type="checkbox"
        aria-label={`Select ${name}`}
        className={CHECKBOX}
        checked={row.ticked || !row.tickable}
        disabled={!row.tickable}
        onChange={() => actions.onTick(person.userId)}
      />
      {row.manageable ? (
        <button
          type="button"
          className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Access for ${name}`}
          onClick={() => actions.onChangeEnd(person)}
        >
          <RowText row={row} />
        </button>
      ) : (
        <div className="min-w-0 flex-1">
          <RowText row={row} />
        </div>
      )}
      <AccessBadge status={row.status} />
    </li>
  );
}

/** People on a phone: one row each, with the person's actions in a sheet. */
export function PeopleList({
  rows,
  actions,
  onTickAll,
}: {
  rows: readonly PersonRow[];
  actions: PersonRowActions;
  onTickAll: () => void;
}) {
  const tickable = rows.filter((row) => row.tickable);
  const allTicked = tickable.length > 0 && tickable.every((row) => row.ticked);
  return (
    <div className="space-y-2">
      {tickable.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onTickAll}
            className="min-h-10 rounded-md px-2 text-sm font-semibold text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {allTicked ? "Clear selection" : "Select all"}
          </button>
        </div>
      )}
      <ul
        className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card"
        data-testid="people-list"
      >
        {rows.map((row) => (
          <ListRow key={row.person.userId} row={row} actions={actions} />
        ))}
      </ul>
    </div>
  );
}
