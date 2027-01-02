import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { AuthInvalidJwtError, type SupabaseClient } from "@supabase/supabase-js";
import { UnauthorizedError } from "../../../shared/api/errors";
import { createApp } from "../../../server/http/app";
import { createAppErrorHandler } from "../../../server/http/composition-root";
import { AGENT_TOOLS } from "../../../server/mcp/mcp-endpoint";
import type { OwnerScopedStorage } from "../../../server/storage/yahoo-token-storage";
import { buildTestDependencies, openedRequest } from "../../support/dependencies";

const APP_ORIGIN = "https://basketball.example.test";
const METADATA = `${APP_ORIGIN}/.well-known/oauth-protected-resource/mcp`;
const CLIENT_ID = "9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d";

/**
 * The tokens this fake Supabase knows: a live agent token, a refreshed one, a
 * browser session's token, an expired one and one whose agent was disconnected.
 */
const TOKENS: Record<string, { sub: string; client_id?: string } | "expired"> = {
  "agent-live": { sub: "user-1", client_id: CLIENT_ID },
  "agent-refreshed": { sub: "user-1", client_id: CLIENT_ID },
  "agent-disconnected": { sub: "user-1", client_id: CLIENT_ID },
  "browser-session": { sub: "user-1" },
  "agent-expired": "expired",
};

function agentClient(token: string) {
  const known = TOKENS[token];
  return {
    token,
    auth: {
      getClaims: vi.fn(async (jwt?: string) =>
        jwt !== token || known === undefined || known === "expired"
          ? { data: null, error: new AuthInvalidJwtError("JWT expired or invalid") }
          : { data: { claims: known }, error: null }
      ),
    },
  } as unknown as SupabaseClient;
}

function buildApp() {
  const openRequest = vi.fn(async function (this: { token: string }) {
    if (this.token === "agent-disconnected")
      throw new UnauthorizedError("Supabase session is no longer active");
    return openedRequest();
  });
  const dependencies = buildTestDependencies({
    createAgentSupabaseClient: agentClient,
    createOwnerStorage: (client) =>
      ({
        openRequest: openRequest.bind(client as unknown as { token: string }),
      }) as unknown as OwnerScopedStorage,
  });
  const app = createApp(dependencies);
  app.use(createAppErrorHandler(dependencies));
  return { app, openRequest };
}

const initialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test-agent", version: "1.0.0" },
  },
};

function mcp(app: ReturnType<typeof buildApp>["app"], token?: string, body: unknown = initialize) {
  const call = request(app)
    .post("/mcp")
    .set("Accept", "application/json, text/event-stream")
    .send(body as object);
  return token ? call.set("Authorization", `Bearer ${token}`) : call;
}

describe("protected-resource metadata", () => {
  it("tells agents the /mcp resource and Supabase as its sign-in server", async () => {
    const { app } = buildApp();
    const response = await request(app).get("/.well-known/oauth-protected-resource/mcp");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBe("*");
    expect(response.body).toEqual({
      resource: `${APP_ORIGIN}/mcp`,
      authorization_servers: ["https://basketball-project.supabase.co/auth/v1"],
      bearer_methods_supported: ["header"],
      resource_name: "Pikachu Basketball",
    });
  });
});

describe("POST /mcp sign-in", () => {
  it("challenges a request with no token so the agent starts sign-in", async () => {
    const { app } = buildApp();
    const response = await mcp(app);

    expect(response.status).toBe(401);
    expect(response.headers["www-authenticate"]).toBe(`Bearer resource_metadata="${METADATA}"`);
    expect(response.headers["cache-control"]).toContain("no-store");
  });

  it("ignores cookies: a browser session can never call a tool", async () => {
    const { app } = buildApp();
    const response = await mcp(app).set("Cookie", "pikachubball-auth=browser-session");
    expect(response.status).toBe(401);
  });

  it.each([
    ["a browser session's token", "browser-session"],
    ["an expired access token", "agent-expired"],
    ["an unknown token", "not-a-token"],
    ["a disconnected agent's token", "agent-disconnected"],
  ])("refuses %s with invalid_token", async (_case, token) => {
    const { app } = buildApp();
    const response = await mcp(app, token);

    expect(response.status).toBe(401);
    expect(response.body.code).toBe("UNAUTHORIZED");
    expect(response.headers["www-authenticate"]).toBe(
      `Bearer error="invalid_token", resource_metadata="${METADATA}"`
    );
  });

  it("serves an agent with a live token, and again once it has refreshed an expired one", async () => {
    const { app, openRequest } = buildApp();

    expect((await mcp(app, "agent-expired")).status).toBe(401);
    const response = await mcp(app, "agent-refreshed");

    expect(response.status).toBe(200);
    expect(response.body.result.serverInfo.name).toBe("pikachu-basketball");
    expect(response.body.result.capabilities).toEqual({ tools: { listChanged: true } });
    expect(response.headers["mcp-session-id"]).toBeUndefined();
    expect(openRequest).toHaveBeenCalledWith(null);
  });

  it("answers tools/list for a signed-in agent", async () => {
    const { app } = buildApp();
    const response = await mcp(app, "agent-live", { jsonrpc: "2.0", id: 2, method: "tools/list" });

    expect(response.status).toBe(200);
    // agent-tools.test.ts checks the list itself; here it only has to be the whole of it.
    expect(response.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual(
      AGENT_TOOLS.map((tool) => tool.name)
    );
  });

  it("refuses a request from another site's page", async () => {
    const { app, openRequest } = buildApp();
    const response = await mcp(app, "agent-live").set("Origin", "https://evil.example");

    expect(response.status).toBe(403);
    expect(openRequest).not.toHaveBeenCalled();
  });

  it("opens no stream and ends no session", async () => {
    const { app } = buildApp();
    for (const method of ["get", "delete"] as const) {
      const response = await request(app)[method]("/mcp").set("Authorization", "Bearer agent-live");
      expect(response.status).toBe(405);
      expect(response.headers.allow).toBe("POST");
    }
  });
});

describe("agent tokens on browser routes", () => {
  it("refuses an agent token even when it is put in the session cookie", async () => {
    const agentInCookie = {
      auth: {
        getClaims: async () => ({
          data: { claims: { sub: "user-1", client_id: CLIENT_ID } },
          error: null,
        }),
      },
    } as unknown as SupabaseClient;
    const storage = { openRequest: vi.fn(openedRequest), deleteAccount: vi.fn() };
    const dependencies = buildTestDependencies({
      createSupabaseClient: () => agentInCookie,
      createOwnerStorage: () => storage as unknown as OwnerScopedStorage,
    });
    const app = createApp(dependencies);
    app.use(createAppErrorHandler(dependencies));

    expect((await request(app).get("/api/me")).status).toBe(401);
    const deletion = await request(app).delete("/api/me").set("Origin", APP_ORIGIN);
    expect(deletion.status).toBe(401);
    expect(storage.deleteAccount).not.toHaveBeenCalled();
    expect(storage.openRequest).not.toHaveBeenCalled();
  });
});
