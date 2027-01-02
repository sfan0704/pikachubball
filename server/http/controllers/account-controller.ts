import type { Request, Response } from "express";
import { meResponseSchema, preferencesSchema } from "../../../shared/api/account";
import { asyncHandler } from "../middleware/error-handler";
import { parseClientInput } from "./client-input";
import type { ServerDependencies } from "../dependencies";
import { getRequestContext } from "../request-context";
import { deleteAccount } from "../../services/account-service";
import { getMe, savePreferences } from "../../services/me-service";
import type { Logger } from "../../utils/logger";

/** Thin HTTP adapter for the user's account: reading it, its preferences, and deleting it, which ends the session. */
export function createAccountController({
  revokeYahooGrant,
  createSupabaseClient,
  features,
  createAdminAccess,
}: Pick<
  ServerDependencies,
  "revokeYahooGrant" | "createSupabaseClient" | "features" | "createAdminAccess"
>) {
  const operationFor = (req: Request) => {
    const { storage, logger, user } = getRequestContext(req);
    return { dependencies: { storage, revokeYahooGrant, logger }, userId: user.userId };
  };

  // Signing in is signing in with Yahoo, so deleting the account also ends the app session.
  // The deletion already happened, so a failure to clear cookies is logged, not raised.
  const endSession = async (req: Request, res: Response, logger: Logger) => {
    const { error } = await createSupabaseClient(req, res).auth.signOut({ scope: "local" });
    if (error) {
      logger.warn("Could not clear the session after removing the Yahoo connection");
    }
  };

  return {
    /** `GET /api/me` */
    getMe: asyncHandler(async (req: Request, res: Response) => {
      const admin = createAdminAccess(createSupabaseClient(req, res));
      res.json(meResponseSchema.parse(await getMe(getRequestContext(req), features, admin)));
    }),

    /** `PUT /api/me/preferences` */
    savePreferences: asyncHandler(async (req: Request, res: Response) => {
      const preferences = parseClientInput(preferencesSchema, req.body);
      res.json(await savePreferences(getRequestContext(req), preferences));
    }),

    /** `DELETE /api/me` */
    deleteAccount: asyncHandler(async (req: Request, res: Response) => {
      const { dependencies, userId } = operationFor(req);
      const result = await deleteAccount(dependencies, userId);
      await endSession(req, res, dependencies.logger);
      res.json(result);
    }),
  };
}
