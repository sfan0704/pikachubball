import type { Request } from "express";
import type { Feature } from "../../shared/api/admin";
import { UnauthorizedError } from "../../shared/api/errors";
import type { FailureLogFields } from "./failure-log-fields";
import type { YahooSessionIdentity } from "./auth/supabase-auth";
import type { YahooApiClient } from "../fantasy/yahoo/yahoo-api-client";
import type { SupabaseProjectionHistory } from "../storage/projection-history";
import type { OwnerScopedStorage } from "../storage/yahoo-token-storage";
import type { Clock } from "../utils/clock";
import type { Logger } from "../utils/logger";

/** What every request has, signed in or not. */
export interface RequestScope {
  readonly requestId: string;
  /** Carries the request id on every line. */
  readonly logger: Logger;
  /** Yahoo HTTP attempts made for this request; logged when it finishes. */
  readonly yahooCalls: { count: number };
  /** Why the request failed, set by the error handler; logged when it finishes. */
  readonly failure: { fields?: FailureLogFields };
}

/** Everything a signed-in request needs, built once by the auth middleware and passed explicitly. */
export interface RequestContext extends RequestScope {
  readonly user: YahooSessionIdentity;
  /** The features the user may use right now, read with the request's opening database call. */
  readonly features: readonly Feature[];
  readonly storage: OwnerScopedStorage;
  readonly clock: Clock;
  /** The OAuth client of the agent making this request; null for the browser. */
  readonly agentClientId: string | null;
  /** The owner's projection history, read as the agent token's user; null for the browser. */
  readonly projectionHistory: SupabaseProjectionHistory | null;
  /** The request's one Yahoo client, created on first use so a request that never calls Yahoo never reads tokens. */
  yahooClient(): Promise<YahooApiClient>;
}

/** Provides a Yahoo client; the services take this instead of building clients. */
export type YahooClientProvider = () => Promise<YahooApiClient>;

declare module "express-serve-static-core" {
  interface Request {
    scope?: RequestScope;
    context?: RequestContext;
  }
}

/** The request's context, or UNAUTHORIZED when it didn't pass the auth middleware. */
export function getRequestContext(req: Request): RequestContext {
  if (!req.context) {
    throw new UnauthorizedError("User not authenticated");
  }
  return req.context;
}

/** How the context makes its Yahoo client. */
export type YahooClientCreator = (
  userId: string,
  storage: OwnerScopedStorage,
  onRequest: () => void
) => Promise<YahooApiClient>;

/** Builds the context for a verified user; the Yahoo client is memoized per request. */
export function createRequestContext(options: {
  scope: RequestScope;
  user: YahooSessionIdentity;
  features: readonly Feature[];
  storage: OwnerScopedStorage;
  clock: Clock;
  createYahooClient: YahooClientCreator;
  /** Set only by the agent sign-in check. */
  agentClientId?: string;
  /** Set only by the agent sign-in check. */
  projectionHistory?: SupabaseProjectionHistory;
}): RequestContext {
  const { scope, user, features, storage, clock, createYahooClient } = options;
  let client: Promise<YahooApiClient> | undefined;
  return {
    ...scope,
    user,
    features,
    storage,
    clock,
    agentClientId: options.agentClientId ?? null,
    projectionHistory: options.projectionHistory ?? null,
    yahooClient: () => {
      client ??= createYahooClient(user.userId, storage, () => {
        scope.yahooCalls.count += 1;
      });
      return client;
    },
  };
}
