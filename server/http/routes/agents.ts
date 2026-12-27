import type { Express, RequestHandler } from "express";
import type { createAgentsController } from "../controllers/agents-controller";

/** What the agents routes need. */
export interface AgentRouteDependencies {
  readonly requireAuth: RequestHandler;
  readonly controller: ReturnType<typeof createAgentsController>;
}

/** Register the consent page's and the Account menu's agent endpoints; browser sessions only. */
export function registerAgentRoutes(
  app: Express,
  { requireAuth, controller }: AgentRouteDependencies
): void {
  app.get("/api/me/agents", requireAuth, controller.listAgents);
  app.delete("/api/me/agents/:clientId", requireAuth, controller.disconnectAgent);
  app.get("/api/oauth/authorizations/:id", requireAuth, controller.getAuthorization);
  app.post("/api/oauth/authorizations/:id", requireAuth, controller.decideAuthorization);
}
