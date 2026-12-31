import { z } from "zod";

/** The most categories one choice may name; no Yahoo league has as many. */
const MAX_PUNTS = 40;

const statIdsSchema = z
  .array(z.string().regex(/^\d{1,9}$/, "must be a category stat id"))
  .max(MAX_PUNTS)
  .refine((ids) => new Set(ids).size === ids.length, "must not repeat a category");

/** The body of `PUT /api/leagues/:key/teams/:team/punts`; an empty list punts nothing. */
export const savePuntsSchema = z.object({ statIds: statIdsSchema }).strict();

/** The categories the user punts for a team, as stat ids; null when they never chose, which is not the same as none. */
export const puntsResponseSchema = z.object({ statIds: statIdsSchema.nullable() });

export type PuntsResponse = z.infer<typeof puntsResponseSchema>;
