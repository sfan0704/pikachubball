import {
  accessChangedResponseSchema,
  adminActivityResponseSchema,
  adminPeopleResponseSchema,
  grantAccessResponseSchema,
  type ChangeAccessEndRequest,
  type Feature,
  type GrantAccessRequest,
} from "@shared/api/admin";
import { apiRequest } from "./http";

/** `GET /api/admin/people`, with `?league=` for one of the admin's leagues. */
export const getAdminPeople = (leagueKey: string | null, signal?: AbortSignal) =>
  apiRequest(
    leagueKey === null
      ? "/api/admin/people"
      : `/api/admin/people?league=${encodeURIComponent(leagueKey)}`,
    adminPeopleResponseSchema,
    { signal }
  );

/** `POST /api/admin/access` */
export const grantAccess = (request: GrantAccessRequest) =>
  apiRequest("/api/admin/access", grantAccessResponseSchema, { method: "POST", body: request });

/** `PATCH /api/admin/access/:userId` */
export const changeAccessEnd = (userId: string, request: ChangeAccessEndRequest) =>
  apiRequest(`/api/admin/access/${encodeURIComponent(userId)}`, accessChangedResponseSchema, {
    method: "PATCH",
    body: request,
  });

/** `DELETE /api/admin/access/:userId?feature=` */
export const revokeAccess = (feature: Feature, userId: string) =>
  apiRequest(
    `/api/admin/access/${encodeURIComponent(userId)}?feature=${encodeURIComponent(feature)}`,
    accessChangedResponseSchema,
    { method: "DELETE" }
  );

/** `GET /api/admin/activity` */
export const getAdminActivity = (signal?: AbortSignal) =>
  apiRequest("/api/admin/activity", adminActivityResponseSchema, { signal });
