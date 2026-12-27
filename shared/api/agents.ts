import { z } from "zod";

/** An agent the user allowed to read their leagues: one Supabase OAuth grant. */
export const connectedAgentSchema = z.object({
  /** The agent's OAuth client id; Disconnect names it. */
  clientId: z.string().uuid(),
  /** The name the agent registered with, such as "Claude". */
  name: z.string(),
  /** When the user allowed it (ISO time). */
  allowedAt: z.string(),
});

export type ConnectedAgent = z.infer<typeof connectedAgentSchema>;

/** The body of `GET /api/me/agents`. */
export const connectedAgentsResponseSchema = z.object({
  agents: z.array(connectedAgentSchema),
});

export type ConnectedAgentsResponse = z.infer<typeof connectedAgentsResponseSchema>;

/** The body of `DELETE /api/me/agents/:clientId`. */
export const disconnectAgentResponseSchema = z.object({ disconnected: z.literal(true) });

/** An agent sign-in waiting for the user's answer on the consent page. */
export const pendingAuthorizationSchema = z.object({
  status: z.literal("pending"),
  /** The name the agent registered with. */
  agentName: z.string(),
  /** Where the agent's sign-in returns to, so the user can tell agents apart. */
  redirectHost: z.string(),
});

/**
 * The body of `GET /api/oauth/authorizations/:id`: the request to show, or,
 * when the user already allowed this agent, where to send the browser.
 */
export const authorizationResponseSchema = z.discriminatedUnion("status", [
  pendingAuthorizationSchema,
  z.object({ status: z.literal("decided"), redirectUrl: z.string().url() }),
]);

export type AuthorizationResponse = z.infer<typeof authorizationResponseSchema>;

/** The body of `POST /api/oauth/authorizations/:id`. */
export const authorizationDecisionSchema = z
  .object({ decision: z.enum(["approve", "deny"]) })
  .strict();

export type AuthorizationDecision = z.infer<typeof authorizationDecisionSchema>["decision"];

/** The answer to a decision: where to send the browser back to the agent. */
export const authorizationDecisionResponseSchema = z.object({ redirectUrl: z.string().url() });

/** Supabase's authorization ids are short lowercase letters and digits. */
export const AUTHORIZATION_ID_PATTERN = /^[a-z0-9]{8,64}$/;
