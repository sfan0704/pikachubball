import type { Request, Response } from "express";
import { leaguesQuerySchema, leaguesResponseSchema } from "../../../shared/api/leagues";
import { leagueScopeParamsSchema } from "../../../shared/api/league-scope";
import { teamTableSchema } from "../../../shared/api/team-table";
import { asyncHandler } from "../middleware/error-handler";
import { parseClientInput } from "./client-input";
import type { ServerDependencies } from "../dependencies";
import { getRequestContext } from "../request-context";
import { getLeagueScope } from "../../services/league-scope-service";
import { listLeagues } from "../../services/leagues-service";

/** Thin HTTP adapter for the league endpoints. */
export function createLeagueController({
  createFantasyDataSource,
}: Pick<ServerDependencies, "createFantasyDataSource">) {
  return {
    /** `GET /api/leagues`: the stored leagues, synced from Yahoo first on `refresh=true` or when due. */
    listLeagues: asyncHandler(async (req: Request, res: Response) => {
      const query = parseClientInput(leaguesQuerySchema, req.query);
      const context = getRequestContext(req);
      const leagues = await listLeagues(
        context.storage,
        createFantasyDataSource(context.yahooClient),
        query.refresh === "true",
        context.clock
      );
      res.json(leaguesResponseSchema.parse({ leagues }));
    }),

    /** `GET /api/leagues/:key/:scope`: the team table for a season or week. */
    getLeagueScope: asyncHandler(async (req: Request, res: Response) => {
      const { key, scope } = parseClientInput(leagueScopeParamsSchema, req.params);
      const context = getRequestContext(req);
      const table = await getLeagueScope(
        context.storage,
        createFantasyDataSource(context.yahooClient),
        key,
        scope
      );
      res.json(teamTableSchema.parse(table));
    }),
  };
}
