import type { AdminPerson } from "@shared/api/admin";
import { useRevokeAccess } from "@/api/admin-hooks";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogConfirmContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorLine } from "./ErrorLine";
import { personName } from "./people-model";

/** "Revoke agent tools for Lee Chen?": their agent stays signed in but can do nothing until granted again. */
export function RevokeConfirm({
  person,
  onOpenChange,
  onRevoked,
}: {
  person: AdminPerson | null;
  onOpenChange: (open: boolean) => void;
  onRevoked: () => void;
}) {
  return (
    <Dialog open={person !== null} onOpenChange={onOpenChange}>
      <DialogConfirmContent role="alertdialog" data-testid="revoke-confirm">
        {person && (
          <RevokeQuestion
            person={person}
            onCancel={() => onOpenChange(false)}
            onRevoked={onRevoked}
          />
        )}
      </DialogConfirmContent>
    </Dialog>
  );
}

function RevokeQuestion({
  person,
  onCancel,
  onRevoked,
}: {
  person: AdminPerson;
  onCancel: () => void;
  onRevoked: () => void;
}) {
  const revoke = useRevokeAccess();
  const run = () =>
    revoke.mutate({ userId: person.userId, feature: "agent_connector" }, { onSuccess: onRevoked });
  return (
    <>
      <DialogTitle className="text-base font-semibold">
        Revoke agent tools for {personName(person)}?
      </DialogTitle>
      <DialogDescription className="text-sm text-muted-foreground">
        Their agent stays connected but can&apos;t use any tool until you grant access again.
      </DialogDescription>
      <ErrorLine error={revoke.error} />
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="outline" disabled={revoke.isPending} onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="destructive" disabled={revoke.isPending} onClick={run}>
          Revoke
        </Button>
      </div>
    </>
  );
}
