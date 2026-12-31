import type { Express } from "express";
import { createRequireAuth } from "../middleware/auth";
import { createRequireAgentAuth } from "../middleware/agent-auth";
import { createRateLimiters } from "../middleware/rate-limiter";
import { createSupabaseAuthController } from "../controllers/supabase-auth-controller";
import { createAccountController } from "../controllers/account-controller";
import { createLeagueController } from "../controllers/league-controller";
import { createPuntsController } from "../controllers/punts-controller";
import { createDailyReportController } from "../controllers/daily-report-controller";
import { createDailyStatsController } from "../controllers/daily-stats-controller";
import { createAgentsController } from "../controllers/agents-controller";
import { createAdminController } from "../controllers/admin-controller";
import type { ServerDependencies } from "../dependencies";
import { registerAdminRoutes } from "./admin";
import { registerAgentRoutes } from "./agents";
import { registerAuthRoutes } from "./auth";
import { registerDailyStatsRoutes } from "./daily-stats";
import { registerDevRoutes } from "./dev";
import { registerLeagueRoutes } from "./leagues";
import { registerMcpRoutes } from "./mcp";
import { registerMeRoutes } from "./me";
import { registerProjectionRoutes } from "./projections";
import type { AgentToolDependencies } from "../../mcp/agent-tool";
import { AgentCallLimit } from "../../mcp/agent-call-limit";
import { PROJECTION_CALLS_PER_MINUTE } from "../../mcp/projection-values";

/** What the agent tools get: their limits, Yahoo sources and the owner's Basketball Monster tools. */
function agentToolDependencies(
  dependencies: ServerDependencies,
  skipLimits: boolean
): AgentToolDependencies {
  const { config } = dependencies;
  return {
    appOrigin: config.auth.appOrigin,
    callLimit: new AgentCallLimit(
      () => dependencies.clock.now(),
      skipLimits ? Number.POSITIVE_INFINITY : undefined
    ),
    createFantasyDataSource: dependencies.createFantasyDataSource,
    createDailyStatsSource: dependencies.createDailyStatsSource,
    projections: dependencies.basketballMonster && {
      ...dependencies.basketballMonster,
      check: dependencies.agentProjectionCheck,
      callLimit: new AgentCallLimit(
        () => dependencies.clock.now(),
        skipLimits ? Number.POSITIVE_INFINITY : PROJECTION_CALLS_PER_MINUTE
      ),
    },
  };
}

/** Register all application routes, building each controller from the dependencies. */
export function registerRoutes(app: Express, dependencies: ServerDependencies): void {
  const { config, createSupabaseClient } = dependencies;
  const requireAuth = createRequireAuth(dependencies);
  const skipLimits = config.nodeEnv === "development" || config.localStack;
  const {
    auth: authLimiter,
    data: dataLimiter,
    leagueRefresh: leagueRefreshLimiter,
    agentSettings: agentSettingsLimiter,
  } = createRateLimiters({ skip: skipLimits });

  app.get("/api/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "pikachubball", commit: config.buildId });
  });

  registerAuthRoutes(app, {
    authLimiter,
    controller: createSupabaseAuthController({
      ...dependencies,
      auth: config.auth,
      createClient: createSupabaseClient,
    }),
  });
  registerDevRoutes(app, dependencies);
  registerMeRoutes(app, {
    requireAuth,
    controller: createAccountController(dependencies),
  });
  registerAgentRoutes(app, {
    requireAuth,
    agentSettingsLimiter,
    controller: createAgentsController(dependencies),
  });
  registerAdminRoutes(app, {
    requireAuth,
    settingsLimiter: agentSettingsLimiter,
    controller: createAdminController(dependencies),
  });
  registerMcpRoutes(app, {
    appOrigin: config.auth.appOrigin,
    supabaseUrl: config.auth.supabaseUrl,
    requireAgentAuth: createRequireAgentAuth(dependencies),
    tools: agentToolDependencies(dependencies, skipLimits),
  });
  registerProjectionRoutes(app, {
    collector: dependencies.projectionCollector,
    checkTriggerSecret: dependencies.checkTriggerSecret,
  });
  registerDailyStatsRoutes(app, {
    requireAuth,
    dataLimiter,
    controller: createDailyStatsController(dependencies),
    reportController: createDailyReportController(dependencies),
  });
  registerLeagueRoutes(app, {
    requireAuth,
    dataLimiter,
    leagueRefreshLimiter,
    controller: createLeagueController(dependencies),
    puntsController: createPuntsController(),
  });
}
