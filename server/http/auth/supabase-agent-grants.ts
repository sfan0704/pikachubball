import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type {
  AuthorizationDecision,
  AuthorizationResponse,
  ConnectedAgent,
} from "../../../shared/api/agents";
import { AppError, NotFoundError, ValidationError } from "../../../shared/api/errors";
import { othersText } from "../../../shared/domain";

const clientSchema = z.object({ id: z.string(), name: z.string().nullish() });

const grantsSchema = z.array(z.object({ client: clientSchema, granted_at: z.string() }));

/** Schemes a browser can run script or read local files through when it navigates to them. */
const UNSAFE_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:", "about:"]);

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether the consent page may send the browser to this address. Whoever
 * registers an agent chooses it, so script-running schemes and plain http to
 * another machine are refused; https, loopback http (agents on the person's
 * own computer) and app schemes such as an editor's own link work.
 */
export function isSafeAgentRedirect(address: string): boolean {
  const url = new URL(address);
  if (UNSAFE_SCHEMES.has(url.protocol)) return false;
  return url.protocol !== "http:" || LOOPBACK_HOSTS.has(url.hostname);
}

function checkedRedirect(address: string): string {
  if (!isSafeAgentRedirect(address)) {
    throw new ValidationError("This agent's return address isn't allowed");
  }
  return address;
}

const detailsSchema = z.union([
  z.object({
    authorization_id: z.string(),
    redirect_uri: z.string().url(),
    client: clientSchema,
  }),
  z.object({ redirect_url: z.string().url() }),
]);

const redirectSchema = z.object({ redirect_url: z.string().url() });

/** What an agent registered as when it gave no name. */
const UNNAMED_AGENT = "Unnamed agent";

/** The longest agent name the Allow page and Agents list show. */
const AGENT_NAME_MAX = 40;

/**
 * The name an agent registered, as people see it: anyone can register any
 * name, so hidden and reordering characters go and it is capped, so it can't
 * disguise itself or push the page's own words away.
 */
function agentNameOf(name: string | null | undefined): string {
  return othersText(name ?? "", AGENT_NAME_MAX) || UNNAMED_AGENT;
}

/** Supabase answers 404 for an unknown or expired authorization, 400 for one already decided. */
function failure(operation: string, error: { status?: number; message?: string }): Error {
  if (error.status === 404 || error.status === 400) {
    return new NotFoundError("Agent sign-in request");
  }
  return new AppError(
    "INTERNAL_ERROR",
    `Supabase ${operation} failed (${error.status ?? "unknown"})`
  );
}

/**
 * The signed-in user's agent grants and pending agent sign-ins, through
 * Supabase Auth's OAuth server acting as that user. Every Supabase answer is
 * validated here; nothing else sees its format.
 */
export interface AgentGrants {
  /** The agents the user allowed. */
  list(): Promise<ConnectedAgent[]>;
  /** Ends every session and refresh token of that agent for this user. */
  revoke(clientId: string): Promise<void>;
  /** A pending agent sign-in, or where to send the browser when it was already allowed. */
  details(authorizationId: string): Promise<AuthorizationResponse>;
  /** Approves or denies a pending agent sign-in; returns where to send the browser. */
  decide(authorizationId: string, decision: AuthorizationDecision): Promise<string>;
}

/** Agent grants for the user the browser client is signed in as. */
export function createSupabaseAgentGrants(client: SupabaseClient): AgentGrants {
  const oauth = client.auth.oauth;
  return {
    async list() {
      const { data, error } = await oauth.listGrants();
      if (error) throw failure("grant list", error);
      return grantsSchema.parse(data).map((grant) => ({
        clientId: grant.client.id,
        name: agentNameOf(grant.client.name),
        allowedAt: grant.granted_at,
      }));
    },

    async revoke(clientId) {
      const { error } = await oauth.revokeGrant({ clientId });
      if (error) throw failure("grant revocation", error);
    },

    async details(authorizationId) {
      const { data, error } = await oauth.getAuthorizationDetails(authorizationId);
      if (error) throw failure("authorization read", error);
      const parsed = detailsSchema.parse(data);
      if ("redirect_url" in parsed) {
        return { status: "decided", redirectUrl: checkedRedirect(parsed.redirect_url) };
      }
      return {
        status: "pending",
        agentName: agentNameOf(parsed.client.name),
        redirectHost: new URL(checkedRedirect(parsed.redirect_uri)).host,
      };
    },

    async decide(authorizationId, decision) {
      const options = { skipBrowserRedirect: true };
      const { data, error } =
        decision === "approve"
          ? await oauth.approveAuthorization(authorizationId, options)
          : await oauth.denyAuthorization(authorizationId, options);
      if (error) throw failure("authorization decision", error);
      return checkedRedirect(redirectSchema.parse(data).redirect_url);
    },
  };
}
