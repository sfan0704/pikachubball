import { Check, ChevronRight, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { agentSetupPrompt } from "./agent-setup-prompt";

/** The address agents connect to: this app's own `/mcp`. */
function serverUrl(): string {
  return `${window.location.origin}/mcp`;
}

type Copied = "yes" | "failed" | null;

/** Copies `text`, and whether the last try worked. */
function useCopy(text: string): [Copied, () => void] {
  const [copied, setCopied] = useState<Copied>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };
  return [copied, () => void copy()];
}

function CopyIcon({ copied }: { copied: Copied }) {
  const Icon = copied === "yes" ? Check : Copy;
  return <Icon className="h-4 w-4" aria-hidden="true" />;
}

/** Says whether copying worked; `what` names the text to select when it didn't. */
function CopyStatus({ copied, what }: { copied: Copied; what: string }) {
  return (
    <p role="status" className="min-h-4 text-xs text-muted-foreground">
      {copied === "yes" && "Copied."}
      {copied === "failed" && `Couldn't copy. Select the ${what} and copy it yourself.`}
    </p>
  );
}

/** The address and the steps by hand, for an app that asks for them. */
function AdvancedSetup({ url }: { url: string }) {
  const [copied, copy] = useCopy(url);
  return (
    <details className="group">
      <summary className="flex h-11 w-fit cursor-pointer list-none items-center gap-1.5 rounded-md pr-2 text-sm font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 group-open:rotate-90" aria-hidden="true" />
        Advanced setup
      </summary>
      <div className="space-y-2 pl-5.5">
        <p className="text-sm text-muted-foreground">
          Add it by hand if your app asks for an address.
        </p>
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
            aria-label="Copy server address"
            onClick={copy}
          >
            <CopyIcon copied={copied} />
            Copy
          </Button>
        </div>
        <CopyStatus copied={copied} what="address" />
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>In your agent, add a custom connector with this address.</li>
          <li>When it opens Pikachu, sign in with Yahoo if asked.</li>
          <li>Choose Allow.</li>
        </ol>
      </div>
    </details>
  );
}

/** How to connect an agent: a prompt to paste into it, or the steps by hand. */
export function ConnectAgent() {
  const url = serverUrl();
  const prompt = agentSetupPrompt(url);
  const [copied, copy] = useCopy(prompt);
  return (
    <section aria-labelledby="agents-connect" className="space-y-2">
      <h3 id="agents-connect" className="text-sm font-semibold">
        Connect an agent
      </h3>
      <p className="text-sm text-muted-foreground">
        Copy this prompt and paste it into your agent. It sets itself up, or tells you where to
        click.
      </p>
      <div className="relative">
        <div
          role="group"
          aria-label="Setup prompt"
          // Focusable so a keyboard can scroll it.
          tabIndex={0}
          className="max-h-34 overflow-y-auto whitespace-pre-line rounded-lg border bg-muted py-2.5 pl-3 pr-12 text-[13px] leading-[19px] wrap-anywhere focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {prompt}
        </div>
        {/* Beside the scrolling text, not in it, so it stays in the corner. */}
        <div className="absolute right-0.5 top-0.5">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Copy prompt"
            title="Copy prompt"
            onClick={copy}
          >
            <CopyIcon copied={copied} />
          </Button>
        </div>
      </div>
      <CopyStatus copied={copied} what="prompt" />
      <AdvancedSetup url={url} />
    </section>
  );
}
