import { Redirect } from "wouter";
import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { describeError, describeSignInError, type ErrorScreenContent } from "./error-screens";

interface ErrorScreenProps {
  error: unknown;
  onRetry: () => void;
  onPickLeague: () => void;
  /** Smaller, for an error above data that is still on screen. */
  inline?: boolean;
}

/** Technical details behind a collapsed "See more": code, server message, reference id. */
export function ErrorDetails({ screen }: { screen: ErrorScreenContent }) {
  if (screen.detail === null && screen.requestId === null) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        See more
      </summary>
      <div className="mt-2 rounded-md border border-border bg-background px-3 py-2 text-xs leading-relaxed text-muted-foreground">
        <p>
          Error code:{" "}
          <span className="font-mono">
            {screen.code}
            {screen.status !== null && ` (${screen.status})`}
          </span>
        </p>
        {screen.detail !== null && (
          <p>
            Message: <span className="font-mono">{screen.detail}</span>
          </p>
        )}
        {screen.requestId !== null && (
          <p>
            Reference: <span className="font-mono">{screen.requestId}</span> — quote this if you ask
            for help.
          </p>
        )}
      </div>
    </details>
  );
}

/** The one screen for any failed request: what happened, what to do, and the request id. */
export function ErrorScreen({ error, onRetry, onPickLeague, inline = false }: ErrorScreenProps) {
  const screen = describeError(error);
  if (screen.action === "sign-in") {
    return <Redirect to="/auth" />;
  }
  return (
    <Alert variant="destructive" role="alert" className={inline ? "mb-4" : "my-8"}>
      <AlertCircle className="h-4 w-4" />
      <AlertTitle>{screen.title}</AlertTitle>
      <AlertDescription className="mt-2 space-y-3">
        <p>{screen.message}</p>
        <ErrorDetails screen={screen} />
        {screen.action === "retry" && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        )}
        {screen.action === "pick-league" && (
          <Button variant="outline" size="sm" onClick={onPickLeague}>
            Choose a league
          </Button>
        )}
        {screen.action === "reconnect-yahoo" && (
          <Button asChild size="sm">
            <a href="/api/auth/yahoo">Sign in with Yahoo</a>
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

/** A failed sign-in check: plain message, collapsed details, a real retry. */
export function SignInErrorScreen({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const screen = describeSignInError(error);
  return (
    <Alert variant="destructive" role="alert" className="my-8">
      <AlertCircle className="h-4 w-4" />
      <AlertTitle>{screen.title}</AlertTitle>
      <AlertDescription className="mt-2 space-y-3">
        <p>{screen.message}</p>
        <ErrorDetails screen={screen} />
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}
