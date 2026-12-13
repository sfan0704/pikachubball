import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { describeError } from "@/features/league/error-screens";
import { removalMessage, type RemovalResult } from "./removal";

/** What the account controls can do; deleting reports what Yahoo confirmed. */
export interface AccountActions {
  deleteData(): Promise<RemovalResult>;
}

function ConfirmationPanel({
  busy,
  onConfirm,
  onCancel,
}: {
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Alert role="alertdialog" aria-labelledby="confirm-title" aria-describedby="confirm-body">
      {/* Under the Account dialog's title, so one level below it. */}
      <h3 id="confirm-title" className="mb-1 font-medium leading-none tracking-tight">
        Delete your data?
      </h3>
      <AlertDescription className="mt-2 space-y-3">
        <p id="confirm-body">
          This removes Pikachu Basketball's access to your Yahoo account, deletes your leagues and
          saved choices, and signs you out. You can sign in with Yahoo again any time to start
          fresh.
        </p>
        <div className="flex gap-2">
          <Button variant="destructive" size="sm" disabled={busy} onClick={onConfirm}>
            Delete my data
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

/** Deleting your data, from the Account dialog; it asks first and says what it removes. */
export function AccountControls({ actions }: { actions: AccountActions }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setMessage(removalMessage(await actions.deleteData()));
      setAsking(false);
    } catch (failure) {
      setError(describeError(failure).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="account-controls">
      {!asking && (
        <Button
          variant="outline"
          className="w-full justify-start text-destructive"
          onClick={() => setAsking(true)}
          disabled={busy}
        >
          <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
          Delete my data
        </Button>
      )}
      {asking && (
        <ConfirmationPanel
          busy={busy}
          onConfirm={() => void run()}
          onCancel={() => setAsking(false)}
        />
      )}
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
    </div>
  );
}
