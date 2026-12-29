import { useState } from "react";
import type { AdminPerson } from "@shared/api/admin";
import { useChangeAccessEnd } from "@/api/admin-hooks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { EndChoice, endIsValid, endsAtOf, type EndValue } from "./EndChoice";
import { ErrorLine } from "./ErrorLine";
import {
  END_OF_SEASON,
  STATUS_LABELS,
  agentGrant,
  endDateValue,
  personDetails,
  personName,
  type AccessStatus,
} from "./people-model";

/** The choice a grant's current end starts the sheet on. */
function currentEnd(person: AdminPerson): EndValue {
  const endsAt = agentGrant(person)?.endsAt ?? null;
  if (endsAt === null) {
    return { kind: "none", date: "" };
  }
  const date = endDateValue(endsAt);
  return date === END_OF_SEASON ? { kind: "season", date: "" } : { kind: "date", date };
}

/**
 * One person's grant: change when it ends and Save, or Revoke access (which
 * asks first). A sheet on a phone, opened by tapping the person; a dialog
 * from md, opened by Change end.
 */
export function PersonDialog({
  person,
  status,
  today,
  canRevoke,
  onOpenChange,
  onRevoke,
}: {
  person: AdminPerson | null;
  status: AccessStatus;
  today: string;
  /** The admin's own grant is changed only by the runbook's Revoke. */
  canRevoke: boolean;
  onOpenChange: (open: boolean) => void;
  onRevoke: (person: AdminPerson) => void;
}) {
  return (
    <Dialog open={person !== null} onOpenChange={onOpenChange}>
      <DialogContent data-testid="person-dialog" className="gap-4">
        {person && (
          <PersonForm
            person={person}
            status={status}
            today={today}
            canRevoke={canRevoke}
            onSaved={() => onOpenChange(false)}
            onRevoke={() => onRevoke(person)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Under the name: email and nickname, then access, agents and when they joined. */
function PersonSummary({ person, status }: { person: AdminPerson; status: AccessStatus }) {
  const contact = [person.email ?? "no email", person.fantasyName].filter(Boolean).join(" · ");
  const details = [STATUS_LABELS[status], ...personDetails(person, { withEnd: false })];
  return (
    <DialogDescription className="text-sm text-muted-foreground">
      {contact}
      <br />
      {details.filter(Boolean).join(" · ")}
    </DialogDescription>
  );
}

function PersonForm({
  person,
  status,
  today,
  canRevoke,
  onSaved,
  onRevoke,
}: {
  person: AdminPerson;
  status: AccessStatus;
  today: string;
  canRevoke: boolean;
  onSaved: () => void;
  onRevoke: () => void;
}) {
  const [end, setEnd] = useState<EndValue>(() => currentEnd(person));
  const change = useChangeAccessEnd();
  const save = () =>
    change.mutate(
      {
        userId: person.userId,
        request: { feature: "agent_connector", endsAt: endsAtOf(end) },
      },
      { onSuccess: onSaved }
    );
  return (
    <>
      <div className="space-y-0.5 pr-10">
        <DialogTitle className="text-lg font-semibold">{personName(person)}</DialogTitle>
        <PersonSummary person={person} status={status} />
      </div>
      <EndChoice value={end} onChange={setEnd} today={today} />
      <ErrorLine error={change.error} />
      <div className="grid grid-cols-2 gap-3">
        {canRevoke ? (
          <Button
            variant="outline"
            className="h-11 border-destructive/40 text-destructive"
            onClick={onRevoke}
          >
            Revoke access
          </Button>
        ) : (
          <span />
        )}
        <Button
          className="h-11"
          disabled={change.isPending || !endIsValid(end, today)}
          onClick={save}
        >
          Save
        </Button>
      </div>
    </>
  );
}
