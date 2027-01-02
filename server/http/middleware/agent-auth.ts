import type { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../../shared/api/errors";
import { readSignedClaims } from "../auth/supabase-auth";
import type { ServerDependencies } from "../dependencies";
import { createRequestContext } from "../request-context";
import { passAuthFailure } from "./auth-failure";

/** Collaborators the agent sign-in check needs. */
export type RequireAgentAuthDependencies = Pick<
  ServerDependencies,
  | "config"
  | "createAgentSupabaseClient"
  | "createOwnerStorage"
  | "createProjectionHistory"
  | "createYahooClient"
  | "clock"
>;

/** Where an agent finds how to sign in to the MCP endpoint (RFC 9728). */
export function protectedResourceMetadataUrl(appOrigin: string): string {
  return `${appOrigin}/.well-known/oauth-protected-resource/mcp`;
}

/** The bearer token in the Authorization header, or null; cookies are never read. */
function bearerToken(req: Request): string | null {
  const match = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/.exec(req.get("authorization") ?? "");
  return match?.[1] ?? null;
}

/**
 * Builds the middleware for `/mcp`: the request must carry an agent token (one
 * issued by Supabase's OAuth server, so it has a `client_id`) in the
 * Authorization header, whose session is still live. A browser session's
 * token is refused, and so is a token whose agent the user disconnected.
 * Genuine auth failures answer 401 with the challenge that sends the agent
 * to sign in again; infrastructure failures keep their real status (503,
 * 429, 500) with no challenge, so an outage never reads as a dead token
 * (FAN-257). A request with no token gets the challenge without an error,
 * as RFC 6750 asks.
 */
export function createRequireAgentAuth(dependencies: RequireAgentAuthDependencies) {
  const metadata = protectedResourceMetadataUrl(dependencies.config.auth.appOrigin);
  return async function requireAgentAuth(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const scope = req.scope;
    if (!scope) {
      next(new Error("The request scope middleware must run before requireAgentAuth"));
      return;
    }
    const token = bearerToken(req);
    if (token === null) {
      res.set("WWW-Authenticate", `Bearer resource_metadata="${metadata}"`);
      next(new UnauthorizedError("Agent sign-in required"));
      return;
    }
    try {
      const client = dependencies.createAgentSupabaseClient(token);
      const { clientId, ...claims } = await readSignedClaims(client, token);
      if (clientId === null) {
        throw new UnauthorizedError("Not an agent token");
      }
      const storage = dependencies.createOwnerStorage(client, claims.userId);
      const { features, ...access } = await storage.openRequest(null);
      req.context = createRequestContext({
        scope,
        user: { ...claims, ...access },
        features,
        storage,
        clock: dependencies.clock,
        createYahooClient: dependencies.createYahooClient,
        agentClientId: clientId,
        projectionHistory: dependencies.createProjectionHistory(client),
      });
      next();
    } catch (error) {
      passAuthFailure(error, scope, res, next, metadata);
    }
  };
}
