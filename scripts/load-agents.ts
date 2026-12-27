// The load test's agents: each manager connects one agent through the local
// stack's OAuth 2.1 server (register, authorize with PKCE, approve on the
// consent API as the signed-in manager, exchange the code), and then calls
// tools on /mcp the way Claude or Muse does. Local stack only.
import { createHash, randomBytes } from "node:crypto";

const REDIRECT_URI = "http://127.0.0.1:9/callback";

/** The JSON a response carries, or a failure naming the step. */
async function json(response: Response, step: string): Promise<Record<string, unknown>> {
  if (!response.ok) {
    throw new Error(`${step} answered ${response.status}`);
  }
  return (await response.json()) as Record<string, unknown>;
}

/** What the agent sign-in needs from a signed-in manager's browser session. */
export interface ConsentSession {
  /** Sends a request to the app with the manager's cookies. */
  send(path: string, init: RequestInit): Promise<Response>;
}

/** One connected agent: it calls tools as its manager with a bearer token. */
export class LoadAgent {
  private nextId = 1;

  private constructor(
    private readonly base: string,
    private readonly accessToken: string
  ) {}

  /** Connects an agent for the manager whose browser session approves it. */
  static async connect(base: string, supabaseUrl: string, session: ConsentSession) {
    const registered = await json(
      await fetch(`${supabaseUrl}/auth/v1/oauth/clients/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Load test agent",
          redirect_uris: [REDIRECT_URI],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        }),
      }),
      "client registration"
    );
    const clientId = String(registered.client_id);
    const verifier = randomBytes(32).toString("base64url");
    const authorize = await fetch(
      `${supabaseUrl}/auth/v1/oauth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
        state: "load",
      })}`,
      { redirect: "manual" }
    );
    const consent = new URL(authorize.headers.get("location") ?? "", base);
    const authorizationId = consent.searchParams.get("authorization_id") ?? "";
    const path = `/api/oauth/authorizations/${authorizationId}`;
    await json(await session.send(path, { method: "GET" }), "consent details");
    const decided = await json(
      await session.send(path, {
        method: "POST",
        headers: { "content-type": "application/json", origin: base },
        body: JSON.stringify({ decision: "approve" }),
      }),
      "consent approval"
    );
    const code = new URL(String(decided.redirectUrl)).searchParams.get("code") ?? "";
    const tokens = await json(
      await fetch(`${supabaseUrl}/auth/v1/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
          client_id: clientId,
          code_verifier: verifier,
        }),
      }),
      "token exchange"
    );
    return new LoadAgent(base, String(tokens.access_token));
  }

  /** Calls one tool; returns how long it took. A tool error fails the load test. */
  async call(name: string, args: Record<string, unknown>): Promise<number> {
    const started = performance.now();
    const body = await json(
      await fetch(`${this.base}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.accessToken}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: this.nextId++,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      }),
      `tool ${name}`
    );
    const result = body.result as { isError?: boolean; content?: { text: string }[] } | undefined;
    if (result === undefined || result.isError === true) {
      throw new Error(`tool ${name} failed: ${result?.content?.[0]?.text ?? JSON.stringify(body)}`);
    }
    return performance.now() - started;
  }
}
