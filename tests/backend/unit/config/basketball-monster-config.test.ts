import { describe, expect, it } from "vitest";
import { loadConfig } from "../../../../server/config/config";

const OWNER = "4f6c2a1e-8b3d-4e5f-9a0b-1c2d3e4f5a6b";
const LINK = "https://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-key";

function environment(overrides: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    ENCRYPTION_KEY: "0123456789abcdef".repeat(4),
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    ...overrides,
  };
}

describe("Basketball Monster configuration", () => {
  it("is off, with no problem, with neither variable", () => {
    const config = loadConfig(environment({}));
    expect(config.basketballMonster).toBeNull();
    expect(config.basketballMonsterProblem).toBeNull();
  });

  it("is on with both", () => {
    const config = loadConfig(environment({ BBM_OWNER_USER_ID: OWNER, BBM_PROJECTIONS_URL: LINK }));
    expect(config.basketballMonster?.ownerUserId).toBe(OWNER);
    expect(config.basketballMonster?.projectionsLink.href).toBe(LINK);
    expect(config.basketballMonsterProblem).toBeNull();
  });

  it.each([
    [{ BBM_OWNER_USER_ID: OWNER }, "BBM_PROJECTIONS_URL isn't set"],
    [{ BBM_PROJECTIONS_URL: LINK }, "BBM_OWNER_USER_ID isn't set"],
    [{ BBM_OWNER_USER_ID: "howard", BBM_PROJECTIONS_URL: LINK }, "isn't a user id"],
  ])("starts with the tools off for %o, saying why", (overrides, problem) => {
    const config = loadConfig(environment(overrides));
    expect(config.basketballMonster).toBeNull();
    expect(config.basketballMonsterProblem).toContain(problem);
  });

  it.each([
    "http://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-key",
    "https://www.basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-key",
    "https://evil.example/dailyprojections.aspx?exportcsv=made-up-key",
    "https://basketballmonster.com/other.aspx?exportcsv=made-up-key",
    "https://basketballmonster.com/dailyprojections.aspx",
    "https://basketballmonster.com/dailyprojections.aspx?exportcsv=",
    "https://basketballmonster.com/dailyprojections.aspx?exportcsv=a&exportcsv=b",
    "https://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-key&x=1",
    "https://user:pw@basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-key",
    "https://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-key#top",
    "not a url made-up-key",
  ])("turns the tools off for %s without echoing it", (link) => {
    const config = loadConfig(environment({ BBM_OWNER_USER_ID: OWNER, BBM_PROJECTIONS_URL: link }));
    expect(config.basketballMonster).toBeNull();
    expect(config.basketballMonsterProblem).toContain("BBM_PROJECTIONS_URL isn't");
    expect(config.basketballMonsterProblem).not.toContain("made-up-key");
  });
});
