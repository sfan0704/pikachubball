import { createServerClient, type CookieOptions } from "@supabase/ssr";
import {
  createClient,
  isAuthError,
  isAuthRetryableFetchError,
  type Session,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import { AppError, UnauthorizedError } from "../../../shared/api/errors";
import { parse, serialize } from "cookie";
import type { Request, Response } from "express";
import type { HostedAuthConfig } from "../../config/config";

export const AUTH_COOKIE_NAME = "pikachubball-auth";
export const YAHOO_PROVIDER = "custom:yahoo";
export const YAHOO_ISSUER = "https://api.login.yahoo.com";
const SET_COOKIE = "Set-Cookie";
export const AUTH_NO_STORE_HEADERS = Object.freeze({
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
});

export interface YahooSessionIdentity {
  userId: string;
  yahooGuid: string;
  displayName: string | null;
  email: string | null;
}

export function hardenCookieOptions(options: CookieOptions, secure: boolean): CookieOptions {
  const { domain: _discardedDomain, ...safeOptions } = options;
  return {
    ...safeOptions,
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
  };
}

export function applyAuthNoStore(res: Response): void {
  res.set(AUTH_NO_STORE_HEADERS);
}

/** Discard SDK-issued session cookies when the app rejects an exchanged callback. */
export function clearAuthSessionCookies(
  req: Request,
  res: Response,
  config: HostedAuthConfig
): void {
  const isSession = (name: string) => /^pikachubball-auth(?:-user)?(?:\.\d+)?$/.test(name);
  const incoming = Object.keys(parse(req.headers.cookie ?? "")).filter(isSession);
  const header = res.getHeader(SET_COOKIE);
  const outgoing = Array.isArray(header)
    ? header.map(String)
    : typeof header === "string"
      ? [header]
      : [];
  const names = new Set([
    ...incoming,
    ...outgoing.map((cookie) => cookie.split("=")[0]).filter(isSession),
  ]);
  const retained = outgoing.filter((cookie) => !isSession(cookie.split("=")[0]));
  res.removeHeader(SET_COOKIE);
  if (retained.length > 0) res.setHeader(SET_COOKIE, retained);
  for (const name of names) {
    res.append(
      SET_COOKIE,
      serialize(
        name,
        "",
        hardenCookieOptions({ maxAge: 0, expires: new Date(0) }, config.secureCookies)
      )
    );
  }
}

/** A Supabase client acting as the request's user, reading and writing session cookies. */
export function createSupabaseRequestClient(
  req: Request,
  res: Response,
  config: HostedAuthConfig
): SupabaseClient {
  const incomingCookies = parse(req.headers.cookie ?? "");

  return createServerClient(config.supabaseUrl, config.supabasePublishableKey, {
    cookieOptions: { name: AUTH_COOKIE_NAME },
    cookies: {
      getAll() {
        return Object.entries(incomingCookies).flatMap(([name, value]) =>
          value === undefined ? [] : [{ name, value }]
        );
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          res.append(
            SET_COOKIE,
            serialize(name, value, hardenCookieOptions(options, config.secureCookies))
          );
        }
      },
    },
  });
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Yahoo identity is missing ${field}`);
  }
  return value;
}

export function projectYahooIdentity(user: User): YahooSessionIdentity {
  const identity = user.identities?.find((candidate) => candidate.provider === YAHOO_PROVIDER);
  if (!identity) {
    throw new Error("Authenticated session is not a Yahoo identity");
  }

  const identityData = identity.identity_data ?? {};
  const issuer = identityData.iss;
  if (issuer !== undefined && issuer !== YAHOO_ISSUER) {
    throw new Error("Yahoo identity issuer does not match");
  }

  return {
    userId: requiredString(user.id, "Supabase subject"),
    yahooGuid: requiredString(identityData.sub, "provider subject"),
    displayName: typeof identityData.name === "string" ? identityData.name : null,
    email: typeof user.email === "string" ? user.email : null,
  };
}

export function requireYahooProviderTokens(session: Session): {
  accessToken: string;
  refreshToken: string;
} {
  return {
    accessToken: requiredString(session.provider_token, "provider access token"),
    refreshToken: requiredString(session.provider_refresh_token, "provider refresh token"),
  };
}

/** The signed-in caller as the signed access token's claims name them. */
export interface SignedClaims {
  userId: string;
  email: string | null;
  /**
   * The OAuth client an agent token was issued to. Supabase's OAuth server adds
   * it to every token it issues; browser sessions have none (FAN-173).
   */
  clientId: string | null;
}

/**
 * Classifies a claims failure (FAN-257): a dead auth service is not a dead
 * session, and telling the caller to sign in again against it helps nobody.
 */
function classifyClaimsError(error: Error & { status?: number }): Error {
  const unavailable =
    isAuthRetryableFetchError(error) ||
    error.name === "AuthUnknownError" ||
    error.status === 0 ||
    (error.status ?? 0) >= 500;
  if (unavailable) {
    return new AppError("AUTH_UNAVAILABLE", "Sign-in isn't responding right now", undefined, {
      cause: error,
    });
  }
  if (error.status === 429) {
    return new AppError("RATE_LIMITED", "Too many sign-in attempts", undefined, {
      cause: error,
    });
  }
  return isAuthError(error)
    ? new UnauthorizedError("Authentication required", { cause: error })
    : error;
}

/** A claim that is a non-empty string, or null. */
function optionalClaim(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Checks the access token's signature and returns its subject: the given
 * bearer token, or the client's own session when none is given. It does not
 * prove the session is still live: the caller must also run the storage's
 * `openRequest`, which rejects a session ended by logout (CAR-132).
 */
export async function readSignedClaims(
  client: SupabaseClient,
  accessToken?: string
): Promise<SignedClaims> {
  const { data, error } = await client.auth.getClaims(accessToken);
  if (error) {
    throw classifyClaimsError(error);
  }
  if (!data?.claims) {
    // No session at all: getClaims reports neither data nor error.
    throw new UnauthorizedError("Authentication required");
  }
  const sub: unknown = data.claims.sub;
  if (typeof sub !== "string" || !sub.trim()) {
    // A verified token with no subject is issuer misconfiguration; signing
    // in again reproduces it, so it is not a 401.
    throw new AppError("INTERNAL_ERROR", "Supabase session claims are invalid");
  }
  return {
    userId: sub,
    email: optionalClaim(data?.claims?.email),
    clientId: optionalClaim(data?.claims?.client_id),
  };
}

/** A Supabase client acting as an agent token's user: no cookies, no stored session. */
export function createSupabaseBearerClient(
  accessToken: string,
  config: HostedAuthConfig
): SupabaseClient {
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}
