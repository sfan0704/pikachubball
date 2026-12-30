import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogConfirmContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { describeError } from "@/features/league/error-screens";
import { removalMessage, type RemovalResult } from "./removal";

/** What the account controls can do; deleting reports what Yahoo confirmed. */
export interface AccountActions {
  deleteData(): Promise<RemovalResult>;
}

/** Runs the deletion and keeps what to show about it: running, its result, or why it failed. */
function useDeletion(actions: AccountActions) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setMessage(removalMessage(await actions.deleteData()));
    } catch (failure) {
      setError(describeError(failure).message);
    } finally {
      setBusy(false);
    }
  };

  return { busy, message, error, run };
}

/** The question Delete my data asks first: what it removes, and how to come back. */
export function DeleteDataDialog({
  open,
  onOpenChange,
  actions,
  isAdmin = false,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: AccountActions;
  /** The admin also loses the admin console, until the runbook adds them again. */
  isAdmin?: boolean;
  /** Where focus goes once it closes: the dialog has no trigger of its own to return to. */
  returnFocus: () => void;
}) {
  const { busy, message, error, run } = useDeletion(actions);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogConfirmContent
        role="alertdialog"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogTitle className="text-base font-semibold">Delete your data?</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          This removes Pikachu Basketball's access to your Yahoo account, disconnects any agents you
          connected, deletes your leagues and saved choices, and signs you out. You can sign in with
          Yahoo again any time to start fresh.
          {isAdmin &&
            " You're the admin: the admin console closes until the admin runbook adds your new account."}
        </DialogDescription>
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy} onClick={() => void run()}>
            Delete my data
          </Button>
        </div>
      </DialogConfirmContent>
    </Dialog>
  );
}
