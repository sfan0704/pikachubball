import { describe, expect, it } from "vitest";
import { loadConfig } from "../../../../server/config/config";

function load(secret: string | undefined) {
  return loadConfig({
    NODE_ENV: "test",
    ENCRYPTION_KEY: "0123456789abcdef".repeat(4),
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    PROJECTIONS_TRIGGER_SECRET: secret,
  });
}

describe("projections trigger secret configuration", () => {
  it("is off without the variable", () => {
    const config = load(undefined);
    expect(config.projectionsTriggerSecret).toBeNull();
    expect(config.projectionsTriggerProblem).toBeNull();
  });

  it("keeps a long URL-safe secret", () => {
    const secret = "Made_up-secret-0123456789abcdefghij";
    expect(load(secret).projectionsTriggerSecret).toBe(secret);
  });

  it.each([
    ["too short", "short-secret"],
    ["not URL-safe", `${"a".repeat(32)} b`],
  ])("ignores a secret that is %s, with a reason that doesn't echo it", (_why, secret) => {
    const config = load(secret);
    expect(config.projectionsTriggerSecret).toBeNull();
    expect(config.projectionsTriggerProblem).toContain("PROJECTIONS_TRIGGER_SECRET");
    expect(config.projectionsTriggerProblem).not.toContain(secret);
  });
});
