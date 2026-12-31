import { z } from "zod";
import { meResponseSchema, preferencesSchema, type Preferences } from "@shared/api/account";
import {
  authorizationDecisionResponseSchema,
  authorizationResponseSchema,
  connectedAgentsResponseSchema,
  disconnectAgentResponseSchema,
  type AuthorizationDecision,
} from "@shared/api/agents";
import type { LeagueScope } from "@shared/api/league-scope";
import { leaguesResponseSchema } from "@shared/api/leagues";
import { puntsResponseSchema } from "@shared/api/punts";
import { teamTableSchema } from "@shared/api/team-table";
import { apiRequest } from "./http";

const signOutSchema = z.object({ success: z.literal(true) });
const removalSchema = z.object({ revokedAtYahoo: z.boolean() });

/** `GET /api/me` */
export const getMe = (signal?: AbortSignal) => apiRequest("/api/me", meResponseSchema, { signal });

/** `PUT /api/me/preferences` */
export const savePreferences = (preferences: Preferences) =>
  apiRequest("/api/me/preferences", preferencesSchema, { method: "PUT", body: preferences });

/** `GET /api/leagues`, replaced from Yahoo first when `refresh` is true. */
export const getLeagues = (refresh = false, signal?: AbortSignal) =>
  apiRequest(`/api/leagues${refresh ? "?refresh=true" : ""}`, leaguesResponseSchema, { signal });

/** `GET /api/leagues/:key/:scope` */
export const getLeagueScope = (leagueKey: string, scope: LeagueScope, signal?: AbortSignal) =>
  apiRequest(`/api/leagues/${encodeURIComponent(leagueKey)}/${scope}`, teamTableSchema, { signal });

const puntsPath = (leagueKey: string, teamKey: string) =>
  `/api/leagues/${encodeURIComponent(leagueKey)}/teams/${encodeURIComponent(teamKey)}/punts`;

/** `GET /api/leagues/:key/teams/:team/punts` */
export const getPunts = (leagueKey: string, teamKey: string, signal?: AbortSignal) =>
  apiRequest(puntsPath(leagueKey, teamKey), puntsResponseSchema, { signal });

/** `PUT /api/leagues/:key/teams/:team/punts` */
export const savePunts = (leagueKey: string, teamKey: string, statIds: readonly string[]) =>
  apiRequest(puntsPath(leagueKey, teamKey), puntsResponseSchema, {
    method: "PUT",
    body: { statIds },
  });

/** `DELETE /api/me` */
export const deleteAccount = () => apiRequest("/api/me", removalSchema, { method: "DELETE" });

/** `POST /api/auth/logout` */
export const signOut = () =>
  apiRequest("/api/auth/logout", signOutSchema, { method: "POST", body: {} });

/** `GET /api/me/agents` */
export const getAgents = (signal?: AbortSignal) =>
  apiRequest("/api/me/agents", connectedAgentsResponseSchema, { signal });

/** `DELETE /api/me/agents/:clientId` */
export const disconnectAgent = (clientId: string) =>
  apiRequest(`/api/me/agents/${encodeURIComponent(clientId)}`, disconnectAgentResponseSchema, {
    method: "DELETE",
  });

/** `GET /api/oauth/authorizations/:id` */
export const getAuthorization = (authorizationId: string, signal?: AbortSignal) =>
  apiRequest(
    `/api/oauth/authorizations/${encodeURIComponent(authorizationId)}`,
    authorizationResponseSchema,
    { signal }
  );

/** `POST /api/oauth/authorizations/:id` */
export const decideAuthorization = (authorizationId: string, decision: AuthorizationDecision) =>
  apiRequest(
    `/api/oauth/authorizations/${encodeURIComponent(authorizationId)}`,
    authorizationDecisionResponseSchema,
    { method: "POST", body: { decision } }
  );
