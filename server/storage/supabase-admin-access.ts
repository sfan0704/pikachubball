import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type {
  AccessGrant,
  AdminActivity,
  ChangeAccessEndRequest,
  Feature,
  GrantAccessRequest,
} from "../../shared/api/admin";
import { ADMIN_ACTIONS, FEATURES } from "../../shared/api/admin";
import { AppError, NotFoundError, ValidationError } from "../../shared/api/errors";

/** A person as `admin_list_people` returns them, before any league's nicknames. */
export interface StoredPerson {
  readonly userId: string;
  readonly profileName: string | null;
  readonly email: string | null;
  readonly signedUpAt: string;
  readonly access: AccessGrant[];
  readonly connectedAgents: number;
  /** Their stored leagues, each with their team in it. */
  readonly leagues: ReadonlyArray<{ readonly leagueKey: string; readonly teamKey: string }>;
}

/**
 * The admin database functions, called as the signed-in user. The database
 * decides who is the admin; every refusal comes back as an AppError, and a
 * non-admin's as NOT_FOUND, so the console's API looks absent to them.
 */
export interface AdminAccess {
  /** Whether the caller is the admin; never throws for a non-admin. */
  isAdmin(): Promise<boolean>;
  listPeople(): Promise<StoredPerson[]>;
  /** Grants a feature; returns how many people it covered. */
  grant(request: GrantAccessRequest): Promise<number>;
  changeEnd(userId: string, request: ChangeAccessEndRequest): Promise<void>;
  revoke(feature: Feature, userId: string): Promise<void>;
  listActivity(limit: number): Promise<AdminActivity[]>;
}

const grantRowSchema = z.object({
  feature: z.enum(FEATURES),
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  granted_at: z.string(),
  note: z.string().nullable(),
});

const personRowSchema = z.object({
  user_id: z.string().uuid(),
  profile_name: z.string().nullable(),
  email: z.string().nullable(),
  signed_up_at: z.string(),
  access: z.array(grantRowSchema),
  connected_agents: z.number().int().nonnegative(),
  leagues: z.array(z.object({ league_key: z.string(), team_key: z.string() })),
});

const activityRowSchema = z.object({
  at: z.string(),
  action: z.enum(ADMIN_ACTIONS),
  user_id: z.string().uuid().nullable(),
  feature: z.string(),
  ends_at: z.string().nullable(),
});

/** Maps the admin functions' error codes to the API's; anything else is a failure. */
function refusal(operation: string, error: { code?: string; message?: string }): AppError {
  switch (error.code) {
    case "42501":
      return new NotFoundError("API route");
    case "22023":
      return new ValidationError(error.message ?? "The change was refused");
    case "P0002":
      return new NotFoundError("Access grant");
    default:
      return new AppError(
        "INTERNAL_ERROR",
        `Supabase ${operation} failed (${error.code ?? "unknown"})`
      );
  }
}

async function call(
  client: SupabaseClient,
  name: string,
  args: Record<string, unknown> | undefined
): Promise<unknown> {
  const { data, error } = await client.rpc(name, args);
  if (error) {
    throw refusal(name, error);
  }
  return data;
}

function toPerson(row: z.infer<typeof personRowSchema>): StoredPerson {
  return {
    userId: row.user_id,
    profileName: row.profile_name,
    email: row.email,
    signedUpAt: row.signed_up_at,
    access: row.access.map((grant) => ({
      feature: grant.feature,
      startsAt: grant.starts_at,
      endsAt: grant.ends_at,
      grantedAt: grant.granted_at,
      note: grant.note,
    })),
    connectedAgents: row.connected_agents,
    leagues: row.leagues.map((league) => ({
      leagueKey: league.league_key,
      teamKey: league.team_key,
    })),
  };
}

/** The admin functions through the browser user's Supabase client. */
export function createSupabaseAdminAccess(client: SupabaseClient): AdminAccess {
  return {
    async isAdmin() {
      return z.boolean().parse(await call(client, "is_app_admin", undefined));
    },

    async listPeople() {
      const rows = z
        .array(personRowSchema)
        .parse(await call(client, "admin_list_people", undefined));
      return rows.map(toPerson);
    },

    async grant({ feature, userIds, endsAt, note }) {
      const data = await call(client, "admin_grant_access", {
        p_feature: feature,
        p_user_ids: userIds,
        p_ends_at: endsAt,
        p_note: note === "" ? null : note,
      });
      return z.number().int().positive().parse(data);
    },

    async changeEnd(userId, { feature, endsAt }) {
      await call(client, "admin_change_access_end", {
        p_feature: feature,
        p_user_id: userId,
        p_ends_at: endsAt,
      });
    },

    async revoke(feature, userId) {
      await call(client, "admin_revoke_access", { p_feature: feature, p_user_id: userId });
    },

    async listActivity(limit) {
      const rows = z
        .array(activityRowSchema)
        .parse(await call(client, "admin_list_activity", { p_limit: limit }));
      return rows.map((row) => ({
        at: row.at,
        action: row.action,
        userId: row.user_id,
        feature: row.feature,
        endsAt: row.ends_at,
      }));
    },
  };
}
