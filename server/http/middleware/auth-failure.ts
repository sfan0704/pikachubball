import type { NextFunction, Response } from "express";
import { AppError, UnauthorizedError } from "../../../shared/api/errors";
import type { RequestScope } from "../request-context";

/** Safe fields naming an underlying cause: class, code and status, never values. */
function causeFields(error: unknown): Record<string, unknown> {
  const cause = error instanceof Error ? error.cause : undefined;
  if (typeof cause !== "object" || cause === null) {
    return {};
  }
  const record = cause as Record<string, unknown>;
  return {
    causeName: cause instanceof Error ? cause.name : undefined,
    causeCode: typeof record.code === "string" ? record.code : undefined,
    causeStatus: typeof record.status === "number" ? record.status : undefined,
  };
}

/**
 * Hands a sign-in failure to the error handler with its real classification
 * (FAN-257). Only a genuine auth failure earns the agent `invalid_token`
 * challenge; every non-401 is logged with its cause so an outage never
 * looks like everyone signing out at once.
 */
export function passAuthFailure(
  error: unknown,
  scope: RequestScope,
  res: Response,
  next: NextFunction,
  agentMetadataUrl?: string
): void {
  if (error instanceof UnauthorizedError) {
    if (agentMetadataUrl !== undefined) {
      res.set(
        "WWW-Authenticate",
        `Bearer error="invalid_token", resource_metadata="${agentMetadataUrl}"`
      );
      next(new UnauthorizedError("Agent token is invalid, expired or disconnected"));
      return;
    }
    next(error);
    return;
  }
  scope.logger.error("sign-in failure", {
    code: error instanceof AppError ? error.code : "UNEXPECTED",
    ...causeFields(error),
  });
  next(error instanceof Error ? error : new Error("Sign-in failed", { cause: error }));
}
