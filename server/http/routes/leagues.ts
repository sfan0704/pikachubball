import type { Express, NextFunction, Request, RequestHandler, Response } from "express";
import type { createLeagueController } from "../controllers/league-controller";
import type { createPuntsController } from "../controllers/punts-controller";

/** What the league routes need. */
export interface LeagueRouteDependencies {
  readonly requireAuth: RequestHandler;
  /** Per-user request limit; runs after requireAuth. */
  readonly dataLimiter: RequestHandler;
  /** Limits refreshing the league list from Yahoo; runs after requireAuth. */
  readonly leagueRefreshLimiter: RequestHandler;
  readonly controller: ReturnType<typeof createLeagueController>;
  readonly puntsController: ReturnType<typeof createPuntsController>;
}

/** Register the league list, the league scope and the punts saved for a team. */
export function registerLeagueRoutes(
  app: Express,
  {
    requireAuth,
    dataLimiter,
    leagueRefreshLimiter,
    controller,
    puntsController,
  }: LeagueRouteDependencies
): void {
  // Only a refresh costs Yahoo calls, so only a refresh counts against the refresh limit.
  const limitRefreshes = (req: Request, res: Response, next: NextFunction) =>
    req.query.refresh === "true" ? leagueRefreshLimiter(req, res, next) : next();
  app.get("/api/leagues", requireAuth, dataLimiter, limitRefreshes, controller.listLeagues);
  app
    .route("/api/leagues/:key/teams/:team/punts")
    .get(requireAuth, dataLimiter, puntsController.getPunts)
    .put(requireAuth, dataLimiter, puntsController.savePunts);
  app.get("/api/leagues/:key/:scope", requireAuth, dataLimiter, controller.getLeagueScope);
}
