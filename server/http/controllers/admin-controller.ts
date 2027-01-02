import type { Request, Response } from "express";
import { z } from "zod";
import {
  ACTIVITY_LIMIT,
  accessChangedResponseSchema,
  adminActivityResponseSchema,
  adminPeopleResponseSchema,
  changeAccessEndRequestSchema,
  featureSchema,
  grantAccessRequestSchema,
  grantAccessResponseSchema,
} from "../../../shared/api/admin";
import { ValidationError } from "../../../shared/api/errors";
import { asyncHandler } from "../middleware/error-handler";
import { parseClientInput } from "./client-input";
import type { ServerDependencies } from "../dependencies";
import { getRequestContext } from "../request-context";
import { listAdminPeople } from "../../services/admin-service";

const peopleQuerySchema = z.object({ league: z.string().min(3).max(128).optional() });

const revokeQuerySchema = z.object({ feature: featureSchema });

function personId(req: Request): string {
  const parsed = z.string().uuid().safeParse(req.params.userId);
  if (!parsed.success) {
    throw new ValidationError("A valid account id is required");
  }
  return parsed.data;
}

/**
 * Thin HTTP adapter for the admin console. Each route calls one admin
 * database function as the signed-in browser user (requireAuth runs first and
 * refuses agent tokens); the database refuses anyone who isn't the admin, and
 * that refusal answers NOT_FOUND, so the console looks absent to them.
 */
export function createAdminController({
  createSupabaseClient,
  createAdminAccess,
  createFantasyDataSource,
}: Pick<
  ServerDependencies,
  "createSupabaseClient" | "createAdminAccess" | "createFantasyDataSource"
>) {
  const admin = (req: Request, res: Response) => createAdminAccess(createSupabaseClient(req, res));

  return {
    /** `GET /api/admin/people?league=` */
    listPeople: asyncHandler(async (req: Request, res: Response) => {
      const { league } = parseClientInput(peopleQuerySchema, req.query);
      const context = getRequestContext(req);
      const body = await listAdminPeople(
        {
          admin: admin(req, res),
          context,
          fantasy: () => createFantasyDataSource(context.yahooClient),
        },
        league ?? null
      );
      res.json(adminPeopleResponseSchema.parse(body));
    }),

    /** `POST /api/admin/access` */
    grantAccess: asyncHandler(async (req: Request, res: Response) => {
      const request = parseClientInput(grantAccessRequestSchema, req.body);
      const granted = await admin(req, res).grant(request);
      res.json(grantAccessResponseSchema.parse({ granted }));
    }),

    /** `PATCH /api/admin/access/:userId` */
    changeAccessEnd: asyncHandler(async (req: Request, res: Response) => {
      const userId = personId(req);
      const request = parseClientInput(changeAccessEndRequestSchema, req.body);
      await admin(req, res).changeEnd(userId, request);
      res.json(accessChangedResponseSchema.parse({ changed: true }));
    }),

    /** `DELETE /api/admin/access/:userId?feature=` */
    revokeAccess: asyncHandler(async (req: Request, res: Response) => {
      const userId = personId(req);
      const { feature } = parseClientInput(revokeQuerySchema, req.query);
      await admin(req, res).revoke(feature, userId);
      res.json(accessChangedResponseSchema.parse({ changed: true }));
    }),

    /** `GET /api/admin/activity` */
    listActivity: asyncHandler(async (req: Request, res: Response) => {
      const activity = await admin(req, res).listActivity(ACTIVITY_LIMIT);
      res.json(adminActivityResponseSchema.parse({ activity }));
    }),
  };
}
