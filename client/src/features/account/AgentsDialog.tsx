import { Check, Copy } from "lucide-react";
import { useState } from "react";
import type { ConnectedAgent } from "@shared/api/agents";
import { useAgents, useDisconnectAgent } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { describeError } from "@/features/league/error-screens";

/** The address agents connect to: this app's own `/mcp`. */
function serverUrl(): string {
  return `${window.location.origin}/mcp`;
}

/** "Dec 27, 2026", in the US Eastern days the rest of the app uses. */
function allowedOn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });
}

/** The server URL with a copy button, and the three steps to connect an agent. */
function ConnectSteps() {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const url = serverUrl();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };
  return (
    <section aria-labelledby="agents-connect" className="space-y-2">
      <h3 id="agents-connect" className="text-sm font-semibold">
        Connect an agent
      </h3>
      <div className="flex items-center gap-2">
        <code
          className="min-w-0 flex-1 truncate rounded-lg border bg-muted px-3 py-2 text-sm"
          data-testid="agents-server-url"
        >
          {url}
        </code>
        <Button
          variant="outline"
          className="h-11 shrink-0"
          aria-label="Copy server URL"
          onClick={() => void copy()}
        >
          {copied === "yes" ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Copy className="h-4 w-4" aria-hidden="true" />
          )}
          Copy
        </Button>
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {copied === "yes" && "Copied."}
        {copied === "failed" && "Couldn't copy. Select the address and copy it yourself."}
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        <li>In your agent, add a custom connector with this URL.</li>
        <li>When it opens Pikachu, sign in with Yahoo if asked.</li>
        <li>Choose Allow.</li>
      </ol>
    </section>
  );
}

/** One connected agent, with its Disconnect button. */
function AgentRow({ agent }: { agent: ConnectedAgent }) {
  const disconnect = useDisconnectAgent();
  return (
    <li className="flex items-center gap-3 py-2" data-testid="agent-row">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{agent.name}</p>
        <p className="text-xs text-muted-foreground">Allowed {allowedOn(agent.allowedAt)}</p>
        {disconnect.error && (
          <p role="alert" className="text-xs text-destructive">
            {describeError(disconnect.error).message}
          </p>
        )}
      </div>
      <Button
        variant="outline"
        className="h-11 shrink-0"
        aria-label={`Disconnect ${agent.name}`}
        disabled={disconnect.isPending}
        onClick={() => disconnect.mutate(agent.clientId)}
      >
        Disconnect
      </Button>
    </li>
  );
}

/** The agents the user allowed: loading, failed, none, or the list. */
function ConnectedAgents({ open }: { open: boolean }) {
  const agents = useAgents(open);
  let body;
  if (agents.isPending) {
    body = <Skeleton className="h-11 w-full" />;
  } else if (agents.error) {
    body = (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">
          {describeError(agents.error).message}
        </p>
        <Button variant="outline" className="h-11" onClick={() => void agents.refetch()}>
          Try again
        </Button>
      </div>
    );
  } else if (agents.data.agents.length === 0) {
    body = <p className="text-sm text-muted-foreground">No agents connected yet.</p>;
  } else {
    body = (
      <ul className="divide-y">
        {agents.data.agents.map((agent) => (
          <AgentRow key={agent.clientId} agent={agent} />
        ))}
      </ul>
    );
  }
  return (
    <section aria-labelledby="agents-connected" className="space-y-1">
      <h3 id="agents-connected" className="text-sm font-semibold">
        Connected agents
      </h3>
      {body}
    </section>
  );
}

/**
 * Account → Agents: how to connect an AI agent to Pikachu, and the agents the
 * user allowed, each with Disconnect. A sheet from the bottom on a phone and a
 * centred dialog from `md`, like the app's other dialogs.
 */
export function AgentsDialog({
  open,
  onOpenChange,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where focus goes once it closes: the dialog has no trigger of its own to return to. */
  returnFocus: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="agents-dialog"
        className="gap-4"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <div className="space-y-1 pr-10">
          <DialogTitle className="text-base font-semibold">Agents</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Let your own AI agent, such as Claude, read your leagues, teams, players and stats.
            Agents can only read; they can&apos;t change anything.
          </DialogDescription>
        </div>
        <ConnectSteps />
        <ConnectedAgents open={open} />
      </DialogContent>
    </Dialog>
  );
}
