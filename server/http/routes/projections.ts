import type { Express, NextFunction, Request, Response } from "express";
import { NotFoundError, UnauthorizedError } from "../../../shared/api/errors";
import { asyncHandler } from "../middleware/error-handler";
import type { TriggerSecretCheck } from "../auth/trigger-secret";
import type { CheckStarter, CollectorResult } from "../../services/projection-collector";

/** What the projections check route needs; null collector means the collector is off. */
export interface ProjectionRouteDependencies {
  readonly collector: { check(startedBy: CheckStarter): Promise<CollectorResult> } | null;
  readonly checkTriggerSecret: TriggerSecretCheck;
}

function bearerToken(req: Request): string {
  const match = /^Bearer (\S+)$/.exec(req.get("authorization") ?? "");
  if (!match?.[1]) {
    throw new UnauthorizedError("Trigger secret required");
  }
  return match[1];
}

/**
 * The timed projections check (FAN-191). Only the Supabase timer may call it;
 * it answers what was recorded and never projection data.
 * Without the collector configured it doesn't exist.
 */
export function registerProjectionRoutes(
  app: Express,
  { collector, checkTriggerSecret }: ProjectionRouteDependencies
): void {
  app.post(
    "/api/internal/projections/check",
    asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
      if (collector === null) {
        next(new NotFoundError("API route"));
        return;
      }
      await checkTriggerSecret(bearerToken(req));
      res.status(200).json(await collector.check("timer"));
    })
  );
}
