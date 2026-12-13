import { LogOut, Trash2, UserRound } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { DeleteDataDialog } from "./AccountControls";
import { useAccountActions } from "./useAccountActions";

/**
 * The header's Account button: a small menu with Sign out and Delete my data,
 * the same at every width. Delete my data asks first in its own dialog.
 */
export function AccountMenu() {
  const actions = useAccountActions();
  const { logout } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      {/* Not modal: a modal menu and the modal confirmation it opens fight over focus. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0"
            aria-label="Account"
            data-testid="button-account"
          >
            <UserRound className="h-5 w-5" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        {/* The menu hands focus to the confirmation it opens instead of back to its button. */}
        <DropdownMenuContent
          aria-label="Account"
          onCloseAutoFocus={(event) => confirming && event.preventDefault()}
        >
          <DropdownMenuItem onSelect={() => void logout()} data-testid="button-logout">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign out
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive" onSelect={() => setConfirming(true)}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Delete my data
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteDataDialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open);
          if (!open) trigger.current?.focus();
        }}
        actions={actions}
      />
    </>
  );
}
