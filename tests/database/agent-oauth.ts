// An agent signing in through the local stack's OAuth 2.1 server the way an MCP
// client does (FAN-173): dynamic registration, authorization code with PKCE,
// the user's approval, then the token exchange. Local stack only.
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const supabaseUrl = process.env.SUPABASE_URL ?? "";
const REDIRECT_URI = "http://127.0.0.1:9/callback";

const tokensSchema = z.object({ access_token: z.string(), refresh_token: z.string() });

/** An agent's tokens, and the client id it registered as. */
export interface AgentSignIn {
  clientId: string;
  accessToken: string;
  refreshToken: string;
}

async function tokenRequest(body: Record<string, string>): Promise<Response> {
  return fetch(`${supabaseUrl}/auth/v1/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
}

/** Registers an agent the way Claude does: a public client with no secret. */
export async function registerAgent(name: string): Promise<string> {
  const response = await fetch(`${supabaseUrl}/auth/v1/oauth/clients/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  return z.object({ client_id: z.string() }).parse(await response.json()).client_id;
}

/** Starts an agent sign-in; returns the id the consent page receives. */
export async function startAuthorization(
  clientId: string,
  extra: Record<string, string> = {}
): Promise<{ authorizationId: string; verifier: string }> {
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "state-1",
    ...extra,
  });
  const response = await fetch(`${supabaseUrl}/auth/v1/oauth/authorize?${query}`, {
    redirect: "manual",
  });
  const consent = new URL(response.headers.get("location") ?? "");
  return { authorizationId: consent.searchParams.get("authorization_id") ?? "", verifier };
}

/** The whole sign-in, with `user` (a browser session) choosing Allow. */
export async function signInAgent(
  user: SupabaseClient,
  name: string,
  extra: Record<string, string> = {}
): Promise<AgentSignIn> {
  const clientId = await registerAgent(name);
  const { authorizationId, verifier } = await startAuthorization(clientId, extra);
  await user.auth.oauth.getAuthorizationDetails(authorizationId);
  const { data } = await user.auth.oauth.approveAuthorization(authorizationId, {
    skipBrowserRedirect: true,
  });
  const code = new URL(data?.redirect_url ?? "").searchParams.get("code") ?? "";
  const response = await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    client_id: clientId,
    code_verifier: verifier,
    ...extra,
  });
  const tokens = tokensSchema.parse(await response.json());
  return { clientId, accessToken: tokens.access_token, refreshToken: tokens.refresh_token };
}

/** Uses a refresh token the way an agent does once its access token expires. */
export async function refreshAgent(agent: AgentSignIn): Promise<Response> {
  return tokenRequest({
    grant_type: "refresh_token",
    refresh_token: agent.refreshToken,
    client_id: agent.clientId,
  });
}

/** An access token's claims, read without checking it (the test only inspects them). */
export function claimsOf(accessToken: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString());
}

/** Parses a refresh response's tokens. */
export async function refreshedTokens(response: Response) {
  return tokensSchema.parse(await response.json());
}
