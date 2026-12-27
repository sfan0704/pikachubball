import { describe, expect, it } from "vitest";
import { loadConfig } from "../../../../server/config/config";

const OWNER = "4f6c2a1e-8b3d-4e5f-9a0b-1c2d3e4f5a6b";
const LINK = "https://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-key";
const RECORDER =
  "postgresql://projections_recorder.abcdefghijklmnop:made-up-password@pooler.example.test:6543/postgres?sslmode=require";

function environment(overrides: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    ENCRYPTION_KEY: "0123456789abcdef".repeat(4),
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    BBM_OWNER_USER_ID: OWNER,
    BBM_PROJECTIONS_URL: LINK,
    ...overrides,
  };
}

/** The reason a recorder setting was left off; the app still starts. */
function problem(overrides: NodeJS.ProcessEnv): string | null {
  const config = loadConfig(environment(overrides));
  expect(config.projectionsRecorderDatabaseUrl).toBeNull();
  return config.projectionsRecorderProblem;
}

describe("projections recorder configuration", () => {
  it("is off without the variable", () => {
    const config = loadConfig(environment({}));
    expect(config.projectionsRecorderDatabaseUrl).toBeNull();
    expect(config.projectionsRecorderProblem).toBeNull();
  });

  it("is on with a recorder connection", () => {
    const config = loadConfig(environment({ PROJECTIONS_RECORDER_DATABASE_URL: RECORDER }));
    expect(config.projectionsRecorderDatabaseUrl).toBe(RECORDER);
  });

  it("needs the Basketball Monster link", () => {
    expect(
      problem({
        BBM_OWNER_USER_ID: undefined,
        BBM_PROJECTIONS_URL: undefined,
        PROJECTIONS_RECORDER_DATABASE_URL: RECORDER,
      })
    ).toContain("needs BBM_PROJECTIONS_URL");
  });

  it.each([
    ["another role", RECORDER.replace("projections_recorder.", "postgres.")],
    ["no TLS", RECORDER.replace("?sslmode=require", "")],
    ["no password", RECORDER.replace(":made-up-password", "")],
    ["another scheme", RECORDER.replace("postgresql://", "https://")],
    ["not a URL", "made-up-password"],
  ])("leaves the collector off for %s, without echoing the value", (_name, value) => {
    const message = problem({ PROJECTIONS_RECORDER_DATABASE_URL: value });
    expect(message).toContain("PROJECTIONS_RECORDER_DATABASE_URL must be");
    expect(message).not.toContain("made-up-password");
  });
});
