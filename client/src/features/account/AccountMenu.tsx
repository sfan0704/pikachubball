import { Bot, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { useAgents, useMe } from "@/api/hooks";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { AccountButton } from "./AccountButton";
import { DeleteDataDialog } from "./AccountControls";
import { AgentsDialog } from "./AgentsDialog";
import { useAccountActions } from "./useAccountActions";

/**
 * Whether the Account menu offers Agents: to people with agent access, and to
 * people without it who still have agents connected, so they can disconnect
 * them (FAN-211). The agent list is read only for people without access.
 */
function useAgentsMenu(): { show: boolean; canConnect: boolean } {
  const me = useMe().data;
  const canConnect = me?.access.includes("agent_connector") === true;
  const agents = useAgents(me !== undefined && !canConnect);
  return { show: canConnect || (agents.data?.agents.length ?? 0) > 0, canConnect };
}

/**
 * The header's Account button: a small menu with Agents (see useAgentsMenu),
 * Admin (only for the admin), Sign out and Delete my data, the same at every
 * width. Agents and Delete my data each open their own dialog; Admin opens the console.
 */
export function AccountMenu() {
  const actions = useAccountActions();
  const { logout } = useAuth();
  const isAdmin = useMe().data?.isAdmin === true;
  const agentsMenu = useAgentsMenu();
  const [, navigate] = useLocation();
  const [confirming, setConfirming] = useState(false);
  const [showingAgents, setShowingAgents] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      {/* Not modal: a modal menu and the modal confirmation it opens fight over focus. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <AccountButton ref={trigger} />
        </DropdownMenuTrigger>
        {/* The menu hands focus to the dialog it opens instead of back to its button. */}
        <DropdownMenuContent
          aria-label="Account"
          onCloseAutoFocus={(event) => (confirming || showingAgents) && event.preventDefault()}
        >
          {agentsMenu.show && (
            <DropdownMenuItem onSelect={() => setShowingAgents(true)} data-testid="button-agents">
              <Bot className="h-4 w-4" aria-hidden="true" />
              Agents
            </DropdownMenuItem>
          )}
          {isAdmin && (
            <DropdownMenuItem onSelect={() => navigate("/admin")} data-testid="button-admin">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin
            </DropdownMenuItem>
          )}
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
      <AgentsDialog
        open={showingAgents}
        onOpenChange={setShowingAgents}
        canConnect={agentsMenu.canConnect}
        returnFocus={() => trigger.current?.focus()}
      />
      <DeleteDataDialog
        open={confirming}
        onOpenChange={setConfirming}
        actions={actions}
        isAdmin={isAdmin}
        returnFocus={() => trigger.current?.focus()}
      />
    </>
  );
}
