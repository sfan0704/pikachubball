import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../server/http/app";
import { createAppErrorHandler } from "../../../server/http/composition-root";
import type { AgentGrants } from "../../../server/http/auth/supabase-agent-grants";
import type { OwnerScopedStorage } from "../../../server/storage/yahoo-token-storage";
import { NotFoundError } from "../../../shared/api/errors";
import {
  buildTestDependencies,
  openedRequest,
  openedRequestWithoutAccess,
  signedInSupabaseClient,
} from "../../support/dependencies";

const APP_ORIGIN = "https://basketball.example.test";
const CLIENT_ID = "9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d";
const AUTHORIZATION = "4xtrupa6wugcofkvd2bhefcdy5p2fju3";

function buildApp(signedIn = true, hasAccess = true) {
  const grants: AgentGrants = {
    list: vi.fn(async () => [
      { clientId: CLIENT_ID, name: "Claude", allowedAt: "2026-12-27T10:30:16Z" },
    ]),
    revoke: vi.fn(async () => undefined),
    details: vi.fn(async () => ({
      status: "pending" as const,
      agentName: "Claude",
      redirectHost: "claude.ai",
    })),
    decide: vi.fn(async (_id: string, decision: string) =>
      decision === "approve"
        ? "https://claude.ai/api/mcp/auth_callback?code=abc&state=s"
        : "https://claude.ai/api/mcp/auth_callback?error=access_denied&state=s"
    ),
  };
  const dependencies = buildTestDependencies({
    ...(signedIn ? { createSupabaseClient: () => signedInSupabaseClient } : {}),
    createOwnerStorage: () =>
      ({
        openRequest: hasAccess ? openedRequest : openedRequestWithoutAccess,
      }) as unknown as OwnerScopedStorage,
    createAgentGrants: () => grants,
  });
  const app = createApp(dependencies);
  app.use(createAppErrorHandler(dependencies));
  return { app, grants };
}

describe("GET /api/me/agents", () => {
  it("lists the agents the user allowed", async () => {
    const { app } = buildApp();
    const response = await request(app).get("/api/me/agents");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      agents: [{ clientId: CLIENT_ID, name: "Claude", allowedAt: "2026-12-27T10:30:16Z" }],
    });
  });

  it("needs a browser session", async () => {
    const { app, grants } = buildApp(false);
    expect((await request(app).get("/api/me/agents")).status).toBe(401);
    expect(grants.list).not.toHaveBeenCalled();
  });

  it("answers past 30 requests a minute with RATE_LIMITED, before calling Supabase", async () => {
    const { app, grants } = buildApp();
    for (let i = 0; i < 30; i += 1) {
      await request(app).get("/api/me/agents").expect(200);
    }

    const limited = await request(app).get("/api/me/agents");

    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ code: "RATE_LIMITED" });
    expect(grants.list).toHaveBeenCalledTimes(30);
  });
});

describe("DELETE /api/me/agents/:clientId", () => {
  it("disconnects that agent", async () => {
    const { app, grants } = buildApp();
    const response = await request(app)
      .delete(`/api/me/agents/${CLIENT_ID}`)
      .set("Origin", APP_ORIGIN);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ disconnected: true });
    expect(grants.revoke).toHaveBeenCalledWith(CLIENT_ID);
  });

  it("refuses an id that isn't an agent id, another site, and no session", async () => {
    const { app, grants } = buildApp();
    const badId = await request(app).delete("/api/me/agents/not-an-id").set("Origin", APP_ORIGIN);
    expect(badId.status).toBe(400);
    const crossSite = await request(app)
      .delete(`/api/me/agents/${CLIENT_ID}`)
      .set("Origin", "https://evil.example");
    expect(crossSite.status).toBe(403);
    const anonymous = await request(buildApp(false).app)
      .delete(`/api/me/agents/${CLIENT_ID}`)
      .set("Origin", APP_ORIGIN);
    expect(anonymous.status).toBe(401);
    expect(grants.revoke).not.toHaveBeenCalled();
  });
});

describe("the consent page's calls", () => {
  it("shows a pending agent sign-in", async () => {
    const { app, grants } = buildApp();
    const response = await request(app).get(`/api/oauth/authorizations/${AUTHORIZATION}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "pending",
      agentName: "Claude",
      redirectHost: "claude.ai",
    });
    expect(grants.details).toHaveBeenCalledWith(AUTHORIZATION);
  });

  it.each([
    ["approve", "code=abc"],
    ["deny", "error=access_denied"],
  ])("answers %s with where to send the browser", async (decision, expected) => {
    const { app, grants } = buildApp();
    const response = await request(app)
      .post(`/api/oauth/authorizations/${AUTHORIZATION}`)
      .set("Origin", APP_ORIGIN)
      .send({ decision });

    expect(response.status).toBe(200);
    expect(response.body.redirectUrl).toContain(expected);
    expect(grants.decide).toHaveBeenCalledWith(AUTHORIZATION, decision);
  });

  it("refuses Allow without agent access and makes no grant, but still lets Deny through", async () => {
    const { app, grants } = buildApp(true, false);
    const approve = await request(app)
      .post(`/api/oauth/authorizations/${AUTHORIZATION}`)
      .set("Origin", APP_ORIGIN)
      .send({ decision: "approve" });

    expect(approve.status).toBe(403);
    expect(approve.body).toMatchObject({
      code: "FORBIDDEN",
      message: "Agent access is invite-only",
    });
    expect(grants.decide).not.toHaveBeenCalled();

    const deny = await request(app)
      .post(`/api/oauth/authorizations/${AUTHORIZATION}`)
      .set("Origin", APP_ORIGIN)
      .send({ decision: "deny" });
    expect(deny.status).toBe(200);
    expect(grants.decide).toHaveBeenCalledExactlyOnceWith(AUTHORIZATION, "deny");
  });

  it("refuses a malformed request id or decision, another site, and no session", async () => {
    const { app, grants } = buildApp();
    expect((await request(app).get("/api/oauth/authorizations/BAD!")).status).toBe(400);
    const badDecision = await request(app)
      .post(`/api/oauth/authorizations/${AUTHORIZATION}`)
      .set("Origin", APP_ORIGIN)
      .send({ decision: "maybe" });
    expect(badDecision.status).toBe(400);
    const crossSite = await request(app)
      .post(`/api/oauth/authorizations/${AUTHORIZATION}`)
      .set("Origin", "https://evil.example")
      .send({ decision: "approve" });
    expect(crossSite.status).toBe(403);
    const anonymous = await request(buildApp(false).app).get(
      `/api/oauth/authorizations/${AUTHORIZATION}`
    );
    expect(anonymous.status).toBe(401);
    expect(grants.decide).not.toHaveBeenCalled();
  });

  it("says so when the sign-in request is unknown or already answered", async () => {
    const { app, grants } = buildApp();
    vi.mocked(grants.details).mockRejectedValue(new NotFoundError("Agent sign-in request"));
    const response = await request(app).get(`/api/oauth/authorizations/${AUTHORIZATION}`);
    expect(response.status).toBe(404);
  });
});
