import { useId, useState } from "react";
import { MAX_GRANT_NOTE } from "@shared/api/admin";
import { useGrantAccess } from "@/api/admin-hooks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { EndChoice, endIsValid, endsAtOf, type EndValue } from "./EndChoice";
import { ErrorLine } from "./ErrorLine";

const START: EndValue = { kind: "season", date: "" };

/** "Grant agent tools to 4 people": when it ends and an optional note, then Grant. */
export function GrantDialog({
  userIds,
  today,
  onOpenChange,
  onGranted,
}: {
  /** The ticked people; the dialog is open while there are any to grant. */
  userIds: readonly string[] | null;
  today: string;
  onOpenChange: (open: boolean) => void;
  onGranted: () => void;
}) {
  const open = userIds !== null && userIds.length > 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="grant-dialog" className="gap-4">
        {open && (
          <GrantForm
            userIds={userIds}
            today={today}
            onCancel={() => onOpenChange(false)}
            onGranted={onGranted}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Howard's own words on the grant, kept with it. */
function NoteField({ value, onChange }: { value: string; onChange: (note: string) => void }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm text-muted-foreground">
        Note (optional)
      </label>
      <input
        id={id}
        value={value}
        maxLength={MAX_GRANT_NOTE}
        placeholder="League beta"
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full rounded-[10px] border border-input bg-background px-3 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  );
}

function GrantForm({
  userIds,
  today,
  onCancel,
  onGranted,
}: {
  userIds: readonly string[];
  today: string;
  onCancel: () => void;
  onGranted: () => void;
}) {
  const [end, setEnd] = useState<EndValue>(START);
  const [note, setNote] = useState("");
  const grant = useGrantAccess();
  const count = userIds.length;
  const submit = () =>
    grant.mutate(
      {
        feature: "agent_connector",
        userIds: [...userIds],
        endsAt: endsAtOf(end),
        note: note.trim() === "" ? null : note.trim(),
      },
      { onSuccess: onGranted }
    );
  return (
    <>
      <div className="pr-10">
        <DialogTitle className="text-lg font-semibold">
          Grant agent tools to {count} {count === 1 ? "person" : "people"}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Choose when their access ends and add an optional note.
        </DialogDescription>
      </div>
      <EndChoice value={end} onChange={setEnd} today={today} />
      <NoteField value={note} onChange={setNote} />
      <ErrorLine error={grant.error} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" className="h-11" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          className="h-11"
          disabled={grant.isPending || !endIsValid(end, today)}
          onClick={submit}
        >
          Grant
        </Button>
      </div>
    </>
  );
}
