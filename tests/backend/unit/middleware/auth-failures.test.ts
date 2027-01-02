import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { AuthApiError, AuthInvalidJwtError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { createRequireAuth } from "../../../../server/http/middleware/auth";
import { createRequireAgentAuth } from "../../../../server/http/middleware/agent-auth";
import { SupabaseOwnerStorage } from "../../../../server/storage/supabase-owner-storage";
import { AppError, ForbiddenError, UnauthorizedError } from "../../../../shared/api/errors";
import { buildTestDependencies } from "../../../support/dependencies";
import { buildRequestScope } from "../../../support/context";
import { createMockNext, createMockRequest, createMockResponse } from "../../fixtures/test-helpers";

/** A logger that records error lines so tests can tell an outage from a logout. */
function recordingLogger() {
  const errors: unknown[][] = [];
  const logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: (...args: unknown[]) => errors.push(args),
    child: () => logger,
  };
  return { logger, errors };
}

function browserRequest() {
  const req = createMockRequest() as Request;
  const { logger, errors } = recordingLogger();
  req.scope = buildRequestScope({ logger: logger as never });
  return { req, res: createMockResponse() as Response, next: createMockNext(), errors };
}

function agentRequest() {
  const { req, res, next, errors } = browserRequest();
  req.get = ((name: string) =>
    name.toLowerCase() === "authorization" ? "Bearer token-1" : undefined) as never;
  res.set = vi.fn() as never;
  return { req, res, next, errors };
}

/** The error handed to next(), which the error handler turns into a status. */
function passedError(next: NextFunction): unknown {
  return vi.mocked(next).mock.calls[0]?.[0];
}

function claimsClient(result: unknown) {
  return { auth: { getClaims: async () => result } } as never;
}

const VALID_CLAIMS = {
  data: { claims: { sub: "user-1", client_id: "client-1" } },
  error: null,
};

describe("sign-in failure classification (FAN-257)", () => {
  it("auth unreachable is 503 on the browser path, logged with its cause", async () => {
    const { req, res, next, errors } = browserRequest();
    const middleware = createRequireAuth(
      buildTestDependencies({
        createSupabaseClient: () =>
          claimsClient({ data: null, error: new AuthRetryableFetchError("fetch failed", 0) }),
      })
    );

    await middleware(req, res, next);

    const error = passedError(next);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("AUTH_UNAVAILABLE");
    expect(errors).toHaveLength(1);
    expect(JSON.stringify(errors[0])).toContain("AuthRetryableFetchError");
  });

  it("auth unreachable is 503 for agents with no invalid_token challenge", async () => {
    const { req, res, next, errors } = agentRequest();
    const middleware = createRequireAgentAuth(
      buildTestDependencies({
        createAgentSupabaseClient: () =>
          claimsClient({ data: null, error: new AuthApiError("down", 503, "unexpected") }),
      })
    );

    await middleware(req, res, next);

    expect((passedError(next) as AppError).code).toBe("AUTH_UNAVAILABLE");
    expect(res.set).not.toHaveBeenCalledWith("WWW-Authenticate", expect.anything());
    expect(errors).toHaveLength(1);
  });

  it("auth 429 stays 429 instead of inducing another sign-in", async () => {
    const { req, res, next } = browserRequest();
    const middleware = createRequireAuth(
      buildTestDependencies({
        createSupabaseClient: () =>
          claimsClient({ data: null, error: new AuthApiError("slow down", 429, "over_limit") }),
      })
    );

    await middleware(req, res, next);

    expect((passedError(next) as AppError).code).toBe("RATE_LIMITED");
  });

  it("an expired token is still 401 with the agent challenge, and not error-logged", async () => {
    const { req, res, next, errors } = agentRequest();
    const middleware = createRequireAgentAuth(
      buildTestDependencies({
        createAgentSupabaseClient: () =>
          claimsClient({ data: null, error: new AuthInvalidJwtError("expired") }),
      })
    );

    await middleware(req, res, next);

    expect(passedError(next)).toBeInstanceOf(UnauthorizedError);
    expect(res.set).toHaveBeenCalledWith(
      "WWW-Authenticate",
      expect.stringContaining('error="invalid_token"')
    );
    expect(errors).toHaveLength(0);
  });

  it("no session at all is still 401, not 500", async () => {
    const { req, res, next, errors } = browserRequest();
    const middleware = createRequireAuth(
      buildTestDependencies({
        createSupabaseClient: () => claimsClient({ data: null, error: null }),
      })
    );

    await middleware(req, res, next);

    expect(passedError(next)).toBeInstanceOf(UnauthorizedError);
    expect(errors).toHaveLength(0);
  });

  it("a verified token with no subject is 500, not 401", async () => {
    const { req, res, next } = browserRequest();
    const middleware = createRequireAuth(
      buildTestDependencies({
        createSupabaseClient: () => claimsClient({ data: { claims: {} }, error: null }),
      })
    );

    await middleware(req, res, next);

    expect((passedError(next) as AppError).code).toBe("INTERNAL_ERROR");
  });

  it("a post-auth wiring throw is 500, not invalid_token", async () => {
    const { req, res, next, errors } = agentRequest();
    const middleware = createRequireAgentAuth(
      buildTestDependencies({
        createAgentSupabaseClient: () => claimsClient(VALID_CLAIMS),
        createOwnerStorage: () =>
          ({
            openRequest: async () => ({ yahooGuid: "g", displayName: null, features: [] }),
          }) as never,
        createProjectionHistory: () => {
          const wiring = new Error("wiring broke") as Error & { code?: string };
          wiring.code = "WIRING_BROKE";
          throw wiring;
        },
      })
    );

    await middleware(req, res, next);

    const error = passedError(next) as Error;
    expect(error).not.toBeInstanceOf(UnauthorizedError);
    expect(error.message).toBe("wiring broke");
    expect(res.set).not.toHaveBeenCalledWith("WWW-Authenticate", expect.anything());
    expect(errors).toHaveLength(1);
    expect(errors[0]?.[1]).toMatchObject({
      code: "UNEXPECTED",
      errorName: "Error",
      errorCode: "WIRING_BROKE",
    });
    expect(JSON.stringify(errors[0])).not.toContain("wiring broke");
  });
});

describe("request-access database failures (FAN-257)", () => {
  function storageReturning(result: unknown) {
    const client = { rpc: async () => result } as never;
    const cipher = { keyVersion: 1, encrypt: () => "", decrypt: () => "" } as never;
    return new SupabaseOwnerStorage(client, "user-1", cipher);
  }

  it.each([
    ["", "AUTH_UNAVAILABLE"],
    ["PGRST002", "AUTH_UNAVAILABLE"],
    ["XX000", "AUTH_UNAVAILABLE"],
    ["42501", "INTERNAL_ERROR"],
    ["42883", "INTERNAL_ERROR"],
    ["PGRST301", "UNAUTHORIZED"],
    ["PGRST303", "UNAUTHORIZED"],
    ["57014", "AUTH_UNAVAILABLE"],
    ["53300", "AUTH_UNAVAILABLE"],
  ])("database code %s becomes %s", async (code, expected) => {
    const storage = storageReturning({ data: null, error: { code, message: "boom" } });

    await expect(storage.openRequest(null)).rejects.toMatchObject({ code: expected });
  });

  it("an unknown feature enum is 500 deployment skew", async () => {
    const storage = storageReturning({
      data: {
        active: true,
        yahoo_guid: "g",
        display_name: null,
        owns_league: null,
        connection: null,
        features: ["future_feature"],
      },
      error: null,
    });

    await expect(storage.openRequest(null)).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
  });

  it("an ended session is 401 and a non-Yahoo identity is 403", async () => {
    await expect(
      storageReturning({ data: { active: false }, error: null }).openRequest(null)
    ).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(
      storageReturning({
        data: {
          active: true,
          yahoo_guid: null,
          display_name: null,
          owns_league: null,
          connection: null,
          features: [],
        },
        error: null,
      }).openRequest(null)
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a transport throw from the RPC is 503", async () => {
    const client = {
      rpc: async () => {
        throw new Error("socket hang up");
      },
    } as never;
    const cipher = { keyVersion: 1, encrypt: () => "", decrypt: () => "" } as never;
    const storage = new SupabaseOwnerStorage(client, "user-1", cipher);

    await expect(storage.openRequest(null)).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
  });
});
