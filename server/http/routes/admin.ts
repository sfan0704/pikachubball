import type { Express, RequestHandler } from "express";
import type { createAdminController } from "../controllers/admin-controller";

/** What the admin routes need. */
export interface AdminRouteDependencies {
  readonly requireAuth: RequestHandler;
  /** The settings limiter the Agents list uses: 30 a minute per user. */
  readonly settingsLimiter: RequestHandler;
  readonly controller: ReturnType<typeof createAdminController>;
}

/** Register the admin console's endpoints; browser sessions only, and NOT_FOUND to anyone but the admin. */
export function registerAdminRoutes(
  app: Express,
  { requireAuth, settingsLimiter, controller }: AdminRouteDependencies
): void {
  const guarded = [requireAuth, settingsLimiter];
  app.get("/api/admin/people", ...guarded, controller.listPeople);
  app.post("/api/admin/access", ...guarded, controller.grantAccess);
  app.patch("/api/admin/access/:userId", ...guarded, controller.changeAccessEnd);
  app.delete("/api/admin/access/:userId", ...guarded, controller.revokeAccess);
  app.get("/api/admin/activity", ...guarded, controller.listActivity);
}
