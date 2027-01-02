import type { Request, Response } from "express";
import { z } from "zod";
import {
  AUTHORIZATION_ID_PATTERN,
  authorizationDecisionSchema,
  type ConnectedAgentsResponse,
} from "../../../shared/api/agents";
import { ForbiddenError, ValidationError } from "../../../shared/api/errors";
import { asyncHandler } from "../middleware/error-handler";
import { parseClientInput } from "./client-input";
import { getRequestContext } from "../request-context";
import type { ServerDependencies } from "../dependencies";

const clientIdSchema = z.string().uuid();

function signInRequestId(req: Request): string {
  const id = req.params.id;
  if (typeof id !== "string" || !AUTHORIZATION_ID_PATTERN.test(id)) {
    throw new ValidationError("A valid agent sign-in request id is required");
  }
  return id;
}

/**
 * Thin HTTP adapter for the user's agents: the consent page's two calls, and
 * the Account menu's list and Disconnect. Every call acts as the signed-in
 * browser user (requireAuth runs first), so a user only ever sees, approves or
 * revokes their own agents' sign-ins.
 */
export function createAgentsController({
  createSupabaseClient,
  createAgentGrants,
}: Pick<ServerDependencies, "createSupabaseClient" | "createAgentGrants">) {
  const grants = (req: Request, res: Response) => createAgentGrants(createSupabaseClient(req, res));

  return {
    /** `GET /api/me/agents` */
    listAgents: asyncHandler(async (req: Request, res: Response) => {
      const body: ConnectedAgentsResponse = { agents: await grants(req, res).list() };
      res.json(body);
    }),

    /** `DELETE /api/me/agents/:clientId` */
    disconnectAgent: asyncHandler(async (req: Request, res: Response) => {
      const parsed = clientIdSchema.safeParse(req.params.clientId);
      if (!parsed.success) {
        throw new ValidationError("A valid agent id is required");
      }
      await grants(req, res).revoke(parsed.data);
      res.json({ disconnected: true });
    }),

    /** `GET /api/oauth/authorizations/:id` */
    getSignInRequest: asyncHandler(async (req: Request, res: Response) => {
      res.json(await grants(req, res).details(signInRequestId(req)));
    }),

    /** `POST /api/oauth/authorizations/:id` */
    answerSignInRequest: asyncHandler(async (req: Request, res: Response) => {
      const id = signInRequestId(req);
      const { decision } = parseClientInput(authorizationDecisionSchema, req.body);
      // Invite-only (FAN-211): without agent access only Deny goes through, so no grant is made.
      if (decision === "approve" && !getRequestContext(req).features.includes("agent_connector")) {
        throw new ForbiddenError("Agent access is invite-only");
      }
      res.json({ redirectUrl: await grants(req, res).decide(id, decision) });
    }),
  };
}
