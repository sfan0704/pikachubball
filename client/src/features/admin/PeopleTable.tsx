import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { AccessBadge, CHECKBOX } from "./AccessBadge";
import { agentGrant, endsLabel, personName, shortDate } from "./people-model";
import type { PersonRow, PersonRowActions } from "./people-row";

const HEAD = "px-3 py-3 text-left text-xs font-semibold text-muted-foreground";
const CELL = "px-3 py-3 align-middle";

/** The header's tick box: ticks every person who can be ticked, up to one grant's worth. */
function SelectAll({ rows, onTickAll }: { rows: readonly PersonRow[]; onTickAll: () => void }) {
  const box = useRef<HTMLInputElement>(null);
  const tickable = rows.filter((row) => row.tickable);
  const ticked = tickable.filter((row) => row.ticked).length;
  const all = tickable.length > 0 && ticked === tickable.length;
  useEffect(() => {
    if (box.current) {
      box.current.indeterminate = ticked > 0 && !all;
    }
  }, [ticked, all]);
  return (
    <input
      ref={box}
      type="checkbox"
      aria-label="Select all"
      className={CHECKBOX}
      checked={all}
      disabled={tickable.length === 0}
      onChange={onTickAll}
    />
  );
}

/** One person as a table row, from md. */
function TableRow({ row, actions }: { row: PersonRow; actions: PersonRowActions }) {
  const { person, status } = row;
  const name = personName(person);
  return (
    <tr className="border-t border-border" data-testid="person-row">
      <td className={`${CELL} w-12`}>
        <input
          type="checkbox"
          aria-label={`Select ${name}`}
          className={CHECKBOX}
          checked={row.ticked || !row.tickable}
          disabled={!row.tickable}
          onChange={() => actions.onTick(person.userId)}
        />
      </td>
      <td className={CELL}>
        <p className="font-semibold">{name}</p>
        <p className="text-sm text-muted-foreground">{person.email ?? "no email"}</p>
      </td>
      <td className={CELL}>{person.fantasyName}</td>
      <td className={`${CELL} whitespace-nowrap`}>{shortDate(person.signedUpAt)}</td>
      <td className={CELL}>
        <AccessBadge status={status} />
      </td>
      <td className={`${CELL} whitespace-nowrap`}>{endsLabel(agentGrant(person))}</td>
      <td className={CELL}>{person.connectedAgents}</td>
      <td className={`${CELL} text-right whitespace-nowrap`}>
        {row.manageable && (
          <div className="inline-flex gap-2">
            <Button
              variant="outline"
              className="h-10"
              aria-label={`Change end for ${name}`}
              onClick={() => actions.onChangeEnd(person)}
            >
              Change end
            </Button>
            {row.revocable && (
              <Button
                variant="outline"
                className="h-10 text-destructive"
                aria-label={`Revoke ${name}`}
                onClick={() => actions.onRevoke(person)}
              >
                Revoke
              </Button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

/** People from md: one table, tick boxes on the left and each grant's actions on the right. */
export function PeopleTable({
  rows,
  actions,
  onTickAll,
}: {
  rows: readonly PersonRow[];
  actions: PersonRowActions;
  onTickAll: () => void;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
      <table className="w-full text-sm" data-testid="people-table">
        <thead className="bg-muted/50">
          <tr>
            <th scope="col" className={`${HEAD} w-12`}>
              <SelectAll rows={rows} onTickAll={onTickAll} />
            </th>
            <th scope="col" className={HEAD}>
              Profile name · email
            </th>
            <th scope="col" className={HEAD}>
              Fantasy name
            </th>
            <th scope="col" className={HEAD}>
              Joined
            </th>
            <th scope="col" className={HEAD}>
              Access
            </th>
            <th scope="col" className={HEAD}>
              Ends
            </th>
            <th scope="col" className={HEAD}>
              Agents
            </th>
            <th scope="col" className={HEAD}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <TableRow key={row.person.userId} row={row} actions={actions} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
