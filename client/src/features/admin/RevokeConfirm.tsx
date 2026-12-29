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
  const revoke = useRevokeAccess();
  const close = () => {
    if (!revoke.isPending) {
      revoke.reset();
      onOpenChange(false);
    }
  };
  const run = (target: AdminPerson) =>
    revoke.mutate({ userId: target.userId, feature: "agent_connector" }, { onSuccess: onRevoked });
  return (
    <Dialog open={person !== null} onOpenChange={(next) => !next && close()}>
      <DialogConfirmContent role="alertdialog" data-testid="revoke-confirm">
        <DialogTitle className="text-base font-semibold">
          Revoke agent tools{person ? ` for ${personName(person)}` : ""}?
        </DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          Their agent stays connected but can&apos;t use any tool until you grant access again.
        </DialogDescription>
        <ErrorLine error={revoke.error} />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" disabled={revoke.isPending} onClick={close}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={revoke.isPending || person === null}
            onClick={() => person && run(person)}
          >
            Revoke
          </Button>
        </div>
      </DialogConfirmContent>
    </Dialog>
  );
}
