import { beforeAll, describe, expect, it } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";
import {
  createWorkflowTokenCheck,
  GITHUB_ACTIONS_ISSUER,
} from "../../../../server/http/auth/github-actions-token";

const AUDIENCE = "https://basketball.example.test";
const WORKFLOW_REF = "sfan0704/pikachubball/.github/workflows/projections.yml@refs/heads/main";
const NOW = Math.floor(Date.parse("2026-12-28T15:07:00.000Z") / 1000);

let keys: JWTVerifyGetKey;
let sign: (
  claims: Record<string, unknown>,
  options?: { audience?: string; issuer?: string }
) => Promise<string>;
let signWithOtherKey: (claims: Record<string, unknown>) => Promise<string>;

const GOOD_CLAIMS = {
  repository: "sfan0704/pikachubball",
  ref: "refs/heads/main",
  job_workflow_ref: WORKFLOW_REF,
  event_name: "schedule",
};

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" };
  keys = createLocalJWKSet({ keys: [jwk] });
  const build = (claims: Record<string, unknown>, audience: string, issuer: string) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt(NOW)
      .setExpirationTime(NOW + 600);
  sign = (claims, options = {}) =>
    build(claims, options.audience ?? AUDIENCE, options.issuer ?? GITHUB_ACTIONS_ISSUER).sign(
      pair.privateKey
    );
  signWithOtherKey = (claims) =>
    build(claims, AUDIENCE, GITHUB_ACTIONS_ISSUER).sign(other.privateKey);
});

describe("createWorkflowTokenCheck", () => {
  const check = () => createWorkflowTokenCheck(keys, AUDIENCE, { now: () => NOW * 1000 });

  it("accepts the projections workflow on main, by schedule or by hand", async () => {
    await expect(check()(await sign(GOOD_CLAIMS))).resolves.toBeUndefined();
    await expect(
      check()(await sign({ ...GOOD_CLAIMS, event_name: "workflow_dispatch" }))
    ).resolves.toBeUndefined();
  });

  it.each([
    [
      "a fork",
      {
        repository: "someone/pikachubball",
        job_workflow_ref: "someone/pikachubball/.github/workflows/projections.yml@refs/heads/main",
      },
    ],
    [
      "another branch",
      {
        ref: "refs/heads/feature",
        job_workflow_ref:
          "sfan0704/pikachubball/.github/workflows/projections.yml@refs/heads/feature",
      },
    ],
    [
      "another workflow",
      { job_workflow_ref: "sfan0704/pikachubball/.github/workflows/ci.yml@refs/heads/main" },
    ],
    ["a pull request event", { event_name: "pull_request" }],
    ["missing claims", { job_workflow_ref: undefined }],
  ])("refuses %s", async (_name, change) => {
    await expect(check()(await sign({ ...GOOD_CLAIMS, ...change }))).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("refuses an expired token", async () => {
    const later = createWorkflowTokenCheck(keys, AUDIENCE, { now: () => (NOW + 3600) * 1000 });
    await expect(later(await sign(GOOD_CLAIMS))).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("refuses a token for another audience, another issuer or another key", async () => {
    await expect(
      check()(await sign(GOOD_CLAIMS, { audience: "https://elsewhere.test" }))
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      check()(await sign(GOOD_CLAIMS, { issuer: "https://issuer.example.test" }))
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(check()(await signWithOtherKey(GOOD_CLAIMS))).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(check()("not-a-token")).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
