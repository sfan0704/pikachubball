import type { Request, Response } from "express";
import { teamParamsSchema } from "../../../shared/api/daily-stats";
import { puntsResponseSchema, savePuntsSchema } from "../../../shared/api/punts";
import { getPunts, savePunts } from "../../services/punts-service";
import { asyncHandler } from "../middleware/error-handler";
import { parseClientInput } from "./client-input";
import { getRequestContext } from "../request-context";

const teamOf = (req: Request) => {
  const { key: leagueKey, team: teamKey } = parseClientInput(teamParamsSchema, req.params);
  return { leagueKey, teamKey };
};

/** Thin HTTP adapter for the punts a user saved for their team. */
export function createPuntsController() {
  return {
    /** `GET /api/leagues/:key/teams/:team/punts` */
    getPunts: asyncHandler(async (req: Request, res: Response) => {
      const punts = await getPunts(getRequestContext(req).storage, teamOf(req));
      res.json(puntsResponseSchema.parse(punts));
    }),

    /** `PUT /api/leagues/:key/teams/:team/punts` */
    savePunts: asyncHandler(async (req: Request, res: Response) => {
      const team = teamOf(req);
      const { statIds } = parseClientInput(savePuntsSchema, req.body);
      const punts = await savePunts(getRequestContext(req).storage, team, statIds);
      res.json(puntsResponseSchema.parse(punts));
    }),
  };
}
