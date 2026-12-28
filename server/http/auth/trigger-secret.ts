import { createHash, timingSafeEqual } from "node:crypto";
import { UnauthorizedError } from "../../../shared/api/errors";

/** Checks that a request carries the Supabase timer's secret; throws UNAUTHORIZED otherwise. */
export type TriggerSecretCheck = (token: string) => Promise<void>;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/**
 * Accepts only the Supabase timer's shared secret (FAN-191). The secret lives
 * only in Supabase Vault and Vercel; without one, nothing can start a timed
 * check. Hashing both sides keeps the comparison constant-time whatever the
 * token's length.
 */
export function acceptTriggerSecret(secret: string | null): TriggerSecretCheck {
  const expected = secret === null ? null : digest(secret);
  return async (token) => {
    if (expected === null || !timingSafeEqual(digest(token), expected)) {
      throw new UnauthorizedError("This caller may not start a projections check");
    }
  };
}
