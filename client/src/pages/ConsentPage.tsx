import { useEffect, type ReactNode } from "react";
import { AUTHORIZATION_ID_PATTERN } from "@shared/api/agents";
import { ApiError } from "@/api/errors";
import { useAuthorization, useDecideAuthorization } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { describeError, describeSignInError } from "@/features/league/error-screens";
import { ErrorDetails } from "@/features/league/ErrorScreen";
import { useAuth } from "@/lib/auth";

/** The agent sign-in this page was opened for, or null when the link is incomplete. */
function authorizationIdFrom(search: string): string | null {
  const id = new URLSearchParams(search).get("authorization_id");
  return id !== null && AUTHORIZATION_ID_PATTERN.test(id) ? id : null;
}

/** Leaves for another address once, after the page has drawn. */
function useLeaveFor(url: string | null) {
  useEffect(() => {
    if (url !== null) window.location.assign(url);
  }, [url]);
}

/** The page's card, headed with whose page it is: the user arrives here from their agent. */
function ConsentCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md" data-testid="consent-page">
        <CardHeader className="space-y-4">
          <p className="flex items-center gap-2 text-[15px] font-bold">
            <img src="/favicon.png" alt="" className="h-7 w-7 rounded-sm" />
            Pikachu Basketball
          </p>
          <CardTitle className="text-xl font-bold">
            {/* An agent names itself, so the name may be one long word. */}
            <h1 className="wrap-anywhere">{title}</h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">{children}</CardContent>
      </Card>
    </main>
  );
}

/** Allow or Deny for one pending agent sign-in; either answer sends the browser back to the agent. */
function ConsentQuestion({
  authorizationId,
  agentName,
  redirectHost,
  yahooName,
}: {
  authorizationId: string;
  agentName: string;
  redirectHost: string;
  /** The signed-in Yahoo account's name; null when Yahoo gave none, and then no line shows. */
  yahooName: string | null;
}) {
  const decide = useDecideAuthorization(authorizationId);
  useLeaveFor(decide.data?.redirectUrl ?? null);
  const busy = decide.isPending || decide.isSuccess;
  return (
    // An agent chooses its own name, so the page shows it quoted, as the agent's claim,
    // and names where the answer returns to, which the agent can't choose freely.
    <ConsentCard title={`Allow “${agentName}” to read your leagues?`}>
      <CardDescription className="text-sm">
        It will be able to read your leagues, teams, players and stats, and nothing else. It
        can&apos;t change anything in Yahoo or in Pikachu. You can disconnect it any time in
        Account, Agents.
      </CardDescription>
      {yahooName !== null && (
        <p className="text-sm text-muted-foreground">
          Signed in with Yahoo as <span className="font-medium text-foreground">{yahooName}</span>.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Agents choose their own names. After you answer, this one takes you back to{" "}
        <span className="font-medium text-foreground">{redirectHost}</span>: allow it only if you
        just started connecting an agent there.
      </p>
      {decide.error && (
        <p role="alert" className="text-sm text-destructive">
          {describeError(decide.error).message}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          variant="outline"
          className="h-11"
          disabled={busy}
          onClick={() => decide.mutate("deny")}
        >
          Deny
        </Button>
        <Button className="h-11" disabled={busy} onClick={() => decide.mutate("approve")}>
          Allow
        </Button>
      </div>
    </ConsentCard>
  );
}

/**
 * For a signed-in person without agent access (FAN-211): says so, and Close
 * denies the sign-in, which sends the browser back to the agent with no grant made.
 */
function InviteOnlyRefusal({
  authorizationId,
  yahooName,
}: {
  authorizationId: string;
  yahooName: string | null;
}) {
  const decide = useDecideAuthorization(authorizationId);
  useLeaveFor(decide.data?.redirectUrl ?? null);
  return (
    <ConsentCard title="Agent access is invite-only">
      <p className="text-sm text-muted-foreground" data-testid="consent-invite-only">
        {yahooName !== null && (
          <>
            Signed in as <span className="font-medium text-foreground">{yahooName}</span>.{" "}
          </>
        )}
        This Yahoo account hasn&apos;t been invited to use agents with Pikachu yet.
      </p>
      {decide.error && (
        <p role="alert" className="text-sm text-destructive">
          {describeError(decide.error).message}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          className="h-11"
          disabled={decide.isPending || decide.isSuccess}
          onClick={() => decide.mutate("deny")}
        >
          Close
        </Button>
      </div>
    </ConsentCard>
  );
}

/** Why the sign-in request can't be shown: expired or answered, or another failure. */
function ConsentFailure({ error }: { error: Error }) {
  const gone = error instanceof ApiError && error.code === "NOT_FOUND";
  return (
    <ConsentCard title="This agent sign-in can't continue">
      <p role="alert" className="text-sm">
        {gone
          ? "This sign-in request has expired or was already answered. Start again from your agent."
          : describeError(error).message}
      </p>
    </ConsentCard>
  );
}

/** Loads the sign-in request for a signed-in user and shows the question, or why it can't. */
function SignedInConsent({
  authorizationId,
  yahooName,
  hasAccess,
}: {
  authorizationId: string;
  yahooName: string | null;
  /** Whether the person may connect agents; without it the page refuses. */
  hasAccess: boolean;
}) {
  const authorization = useAuthorization(authorizationId);
  const decided = authorization.data?.status === "decided" ? authorization.data.redirectUrl : null;
  useLeaveFor(decided);
  if (authorization.error) {
    return <ConsentFailure error={authorization.error} />;
  }
  if (authorization.data?.status === "pending" && !hasAccess) {
    return <InviteOnlyRefusal authorizationId={authorizationId} yahooName={yahooName} />;
  }
  if (authorization.data?.status === "pending") {
    return (
      <ConsentQuestion
        authorizationId={authorizationId}
        yahooName={yahooName}
        {...authorization.data}
      />
    );
  }
  return (
    <ConsentCard title={decided ? "Returning you to your agent" : "Loading the agent's request"}>
      <Skeleton className="h-11 w-full" />
    </ConsentCard>
  );
}

/**
 * `/oauth/consent`, where Supabase's OAuth server sends the user when their
 * agent signs in (FAN-173). Without a browser session it starts Yahoo sign-in
 * and comes back here; then it asks Allow or Deny. The browser never sees a
 * token: the server answers Supabase and returns where to go next.
 */
export default function ConsentPage() {
  const { user, isLoading, error, retry } = useAuth();
  const authorizationId = authorizationIdFrom(window.location.search);
  const signIn =
    !isLoading && !error && user === null && authorizationId !== null
      ? `/api/auth/yahoo?next=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`
      : null;
  useLeaveFor(signIn);

  if (authorizationId === null) {
    return (
      <ConsentCard title="This agent sign-in link isn't complete">
        <p role="alert" className="text-sm">
          Start connecting again from your agent.
        </p>
      </ConsentCard>
    );
  }
  // A failed sign-in check stays here; restarting Yahoo sign-in would loop the prompt.
  if (error) {
    const screen = describeSignInError(error);
    return (
      <ConsentCard title={screen.title}>
        <p role="alert" className="text-sm text-muted-foreground">
          Nothing was approved. {screen.message}
        </p>
        <ErrorDetails screen={screen} />
        <Button variant="outline" onClick={retry}>
          Try again
        </Button>
      </ConsentCard>
    );
  }
  if (isLoading || user === null) {
    return (
      <ConsentCard
        title={isLoading ? "Loading the agent's request" : "Taking you to Yahoo sign-in"}
      >
        <Skeleton className="h-11 w-full" />
      </ConsentCard>
    );
  }
  return (
    <SignedInConsent
      authorizationId={authorizationId}
      yahooName={user.displayName}
      hasAccess={user.access.includes("agent_connector")}
    />
  );
}
