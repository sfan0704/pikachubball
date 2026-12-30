import type { Request, Response } from "express";
import type { Provider, Session, SupabaseClient } from "@supabase/supabase-js";
import { parse, serialize } from "cookie";
import { asyncHandler } from "../middleware/error-handler";
import { UnauthorizedError, ValidationError } from "../../../shared/api/errors";
import type { HostedAuthConfig } from "../../config/config";
import {
  applyAuthNoStore,
  clearAuthSessionCookies,
  hardenCookieOptions,
  projectYahooIdentity,
  requireYahooProviderTokens,
  YAHOO_PROVIDER,
} from "../auth/supabase-auth";
import type { ServerDependencies } from "../dependencies";
import { createRequestContext, type RequestContext } from "../request-context";
import { failureLogFields } from "../failure-log-fields";
import { syncLeagues } from "../../services/leagues-service";
import {
  RETURN_PATH_COOKIE,
  RETURN_PATH_MAX_AGE_SECONDS,
  safeReturnPath,
} from "../auth/return-path";

// Yahoo access tokens last one hour; the Supabase session doesn't report the
// provider token's own expiry.
const YAHOO_ACCESS_TOKEN_SECONDS = 3600;

/** What the sign-in controller needs from the composition root. */
export interface AuthControllerDependencies extends Pick<
  ServerDependencies,
  "clock" | "createOwnerStorage" | "createYahooClient" | "createFantasyDataSource"
> {
  readonly auth: HostedAuthConfig;
  createClient(req: Request, res: Response): SupabaseClient;
}

/**
 * Saves the user's leagues right after sign-in. A failure never blocks
 * sign-in: it is logged, and `GET /api/leagues` fetches them when it finds none.
 */
async function syncLeaguesAfterSignIn(
  context: RequestContext,
  createFantasyDataSource: AuthControllerDependencies["createFantasyDataSource"]
): Promise<void> {
  try {
    await syncLeagues(context.storage, createFantasyDataSource(context.yahooClient));
  } catch (error) {
    context.logger.warn(
      "League sync at sign-in failed; retried on first request",
      failureLogFields(error)
    );
  }
}

/**
 * One Yahoo sign-in covers Fantasy access: the provider's scopes include
 * fspt-r, and Supabase hands its Yahoo tokens to the callback once. They are
 * stored for the signed-in user, then the user's leagues are synced.
 */
async function connectYahoo(
  req: Request,
  client: SupabaseClient,
  session: Session,
  dependencies: AuthControllerDependencies
): Promise<void> {
  let identity;
  let tokens;
  try {
    identity = projectYahooIdentity(session.user);
    tokens = requireYahooProviderTokens(session);
  } catch {
    throw new UnauthorizedError("Yahoo authentication response was incomplete");
  }

  const { clock } = dependencies;
  const storage = dependencies.createOwnerStorage(client, identity.userId);
  await storage.saveYahooConnection({
    ...identity,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: Math.floor(clock.now() / 1000) + YAHOO_ACCESS_TOKEN_SECONDS,
  });
  if (!req.scope) {
    throw new Error("The request scope middleware must run before sign-in");
  }
  const context = createRequestContext({
    scope: req.scope,
    user: identity,
    // The callback only refreshes the stored leagues, which no feature gates.
    features: [],
    storage,
    clock,
    createYahooClient: dependencies.createYahooClient,
  });
  await syncLeaguesAfterSignIn(context, dependencies.createFantasyDataSource);
}

/** Remembers where sign-in returns to, or forgets it; only for the sign-in callback. */
function setReturnPath(res: Response, path: string | null, secure: boolean): void {
  res.append(
    "Set-Cookie",
    serialize(
      RETURN_PATH_COOKIE,
      path ?? "",
      hardenCookieOptions({ maxAge: path ? RETURN_PATH_MAX_AGE_SECONDS : 0 }, secure)
    )
  );
}

/** Where the callback sends the browser: a remembered return path (then forgotten), or the app. */
function takeReturnPath(req: Request, res: Response, secure: boolean): string {
  const returnPath = safeReturnPath(parse(req.headers.cookie ?? "")[RETURN_PATH_COOKIE]);
  if (returnPath === null) {
    return "/?yahoo_connected=true";
  }
  setReturnPath(res, null, secure);
  return returnPath;
}

export function createSupabaseAuthController(dependencies: AuthControllerDependencies) {
  return {
    beginYahooLogin: asyncHandler(async (req: Request, res: Response) => {
      applyAuthNoStore(res);
      const config = dependencies.auth;
      const client = dependencies.createClient(req, res);
      const { data, error } = await client.auth.signInWithOAuth({
        provider: YAHOO_PROVIDER as Provider,
        options: {
          redirectTo: `${config.appOrigin}/api/auth/callback`,
          skipBrowserRedirect: true,
          scopes: "openid profile email fspt-r",
          // Yahoo keeps its own browser sign-in after the user leaves this app;
          // without this it would hand back the same account without asking.
          queryParams: {
            prompt: "login",
          },
        },
      });
      if (error || !data.url) {
        throw new ValidationError("Unable to start Yahoo authentication");
      }

      const redirect = new URL(data.url);
      if (redirect.protocol !== "https:" || redirect.origin !== config.supabaseUrl) {
        throw new ValidationError("Authentication redirect is invalid");
      }
      // The agent consent page signs the user in and comes back to itself (FAN-173).
      setReturnPath(res, safeReturnPath(req.query.next), config.secureCookies);
      res.redirect(302, redirect.toString());
    }),

    completeYahooLogin: asyncHandler(async (req: Request, res: Response) => {
      applyAuthNoStore(res);
      const code = req.query.code;
      if (typeof code !== "string" || !code.trim()) {
        throw new ValidationError("Missing authorization code");
      }

      const client = dependencies.createClient(req, res);
      const { data, error } = await client.auth.exchangeCodeForSession(code);
      if (error || !data.session) {
        throw new UnauthorizedError("Yahoo authentication callback was rejected");
      }

      try {
        await connectYahoo(req, client, data.session, dependencies);
      } catch (error) {
        // Exchange writes cookies before the app validates Yahoo/token handoff.
        clearAuthSessionCookies(req, res, dependencies.auth);
        throw error;
      }
      res.redirect(303, takeReturnPath(req, res, dependencies.auth.secureCookies));
    }),

    logout: asyncHandler(async (req: Request, res: Response) => {
      applyAuthNoStore(res);
      const client = dependencies.createClient(req, res);
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) {
        throw new UnauthorizedError("Unable to end the current session");
      }
      res.json({ success: true });
    }),
  };
}
