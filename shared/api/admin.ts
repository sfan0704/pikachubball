import { z } from "zod";

/** The features a grant can cover; Basketball Monster stays owner-only and isn't one. */
export const FEATURES = ["agent_connector"] as const;

/** A feature a person can be granted. */
export const featureSchema = z.enum(FEATURES);

export type Feature = z.infer<typeof featureSchema>;

/** The most people one grant covers, as the database allows. */
export const MAX_GRANT_PEOPLE = 30;

/** The longest note a grant keeps. */
export const MAX_GRANT_NOTE = 200;

/** One of a person's grants, as the admin sees it. */
export const accessGrantSchema = z.object({
  feature: featureSchema,
  /** When it starts applying (ISO time). */
  startsAt: z.string(),
  /** When it stops applying (ISO time); null for no end. */
  endsAt: z.string().nullable(),
  grantedAt: z.string(),
  note: z.string().nullable(),
});

export type AccessGrant = z.infer<typeof accessGrantSchema>;

/** One Pikachu account in the People tab. */
export const adminPersonSchema = z.object({
  userId: z.string().uuid(),
  /** Their Yahoo profile name, read live from the account; null when Yahoo sent none. */
  profileName: z.string().nullable(),
  /** The email on their Yahoo account; null when Yahoo sent none. */
  email: z.string().nullable(),
  /** Their manager nickname in the league picked, read live from Yahoo; null with no league picked, or when hidden. */
  fantasyName: z.string().nullable(),
  signedUpAt: z.string(),
  access: z.array(accessGrantSchema),
  /** Agents they have connected and not disconnected. */
  connectedAgents: z.number().int().nonnegative(),
});

export type AdminPerson = z.infer<typeof adminPersonSchema>;

/** The body of `GET /api/admin/people`: everyone, or with `?league=` the people in that league. */
export const adminPeopleResponseSchema = z.object({
  /** The league the list is filtered to; null for everyone. */
  leagueKey: z.string().nullable(),
  people: z.array(adminPersonSchema),
});

export type AdminPeopleResponse = z.infer<typeof adminPeopleResponseSchema>;

/** The body of `POST /api/admin/access`. */
export const grantAccessRequestSchema = z
  .object({
    feature: featureSchema,
    userIds: z.array(z.string().uuid()).min(1).max(MAX_GRANT_PEOPLE),
    /** ISO time; null for no end. */
    endsAt: z.string().datetime({ offset: true }).nullable(),
    note: z.string().trim().max(MAX_GRANT_NOTE).nullable(),
  })
  .strict();

export type GrantAccessRequest = z.infer<typeof grantAccessRequestSchema>;

/** The answer to a grant: how many people it covered. */
export const grantAccessResponseSchema = z.object({ granted: z.number().int().positive() });

/** The body of `PATCH /api/admin/access/:userId`. */
export const changeAccessEndRequestSchema = z
  .object({
    feature: featureSchema,
    endsAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();

export type ChangeAccessEndRequest = z.infer<typeof changeAccessEndRequestSchema>;

/** The answer to changing an end date or revoking. */
export const accessChangedResponseSchema = z.object({ changed: z.literal(true) });

/** The admin actions the log records. */
export const ADMIN_ACTIONS = ["grant", "change_end", "revoke"] as const;

/** One row of the Activity tab. */
export const adminActivitySchema = z.object({
  at: z.string(),
  action: z.enum(ADMIN_ACTIONS),
  /** The person it was about; null once they deleted their data. */
  userId: z.string().uuid().nullable(),
  feature: z.string(),
  /** The end date it set; null for no end or a revoke. */
  endsAt: z.string().nullable(),
});

export type AdminActivity = z.infer<typeof adminActivitySchema>;

/** The body of `GET /api/admin/activity`: the latest admin actions, newest first. */
export const adminActivityResponseSchema = z.object({
  activity: z.array(adminActivitySchema),
});

export type AdminActivityResponse = z.infer<typeof adminActivityResponseSchema>;

/** How many actions the Activity tab shows. */
export const ACTIVITY_LIMIT = 100;
