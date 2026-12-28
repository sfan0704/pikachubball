import { createHash, timingSafeEqual } from "node:crypto";
import type { WorkflowTokenCheck } from "./github-actions-token";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/**
 * Accepts the Supabase timer's shared secret, or else whatever the workflow
 * check accepts. The secret lives only in Supabase Vault and Vercel; GitHub's
 * schedule skipped most of its runs (FAN-191), so the database's own timer
 * starts the check. Hashing both sides keeps the comparison constant-time
 * whatever the token's length.
 */
export function acceptTriggerSecret(
  secret: string | null,
  workflowCheck: WorkflowTokenCheck
): WorkflowTokenCheck {
  if (secret === null) {
    return workflowCheck;
  }
  const expected = digest(secret);
  return async (token) => {
    if (timingSafeEqual(digest(token), expected)) {
      return;
    }
    await workflowCheck(token);
  };
}
