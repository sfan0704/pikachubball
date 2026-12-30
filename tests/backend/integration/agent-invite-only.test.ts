import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import {
  AGENT_LEAGUE,
  buildAgentApp,
  callTool,
  startStandIn,
  type StandIn,
} from "../../support/agent-tools";
import { openedRequest, openedRequestWithoutAccess } from "../../support/dependencies";
import { INVITE_ONLY_TOOL_MESSAGE } from "../../../server/mcp/agent-tool";

// Invite-only agent tools (FAN-211). Which grants count (none, ended, not yet
// started, revoked) is the database's answer, tested in tests/database; here
// the caller's features come from the storage double's opening read.

let standIn: StandIn;

beforeAll(async () => {
  standIn = await startStandIn();
});

afterAll(() => new Promise<void>((resolve) => standIn.server.close(() => resolve())));

beforeEach(() => standIn.scenario("ok"));

const INVITE_ONLY = { code: "FORBIDDEN", message: INVITE_ONLY_TOOL_MESSAGE };

/** A tiny Basketball Monster file, so the owner's tools are listed. */
function csvFetch() {
  return vi.fn(async () => new Response("Name,Team\n")) as unknown as typeof fetch;
}

describe("an agent whose user has no agent access", () => {
  it("still lists the tools, so the agent can tell the user why", async () => {
    const { app, storage } = buildAgentApp(standIn);
    storage.openRequest.mockImplementation(openedRequestWithoutAccess);

    const response = await request(app)
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .set("Authorization", "Bearer agent-token")
      .send({ jsonrpc: "2.0", id: 2, method: "tools/list" });

    expect(response.status).toBe(200);
    expect(response.body.result.tools).toHaveLength(12);
  });

  it("gets the invite-only tool error on every call, not a 401, and Yahoo is never called", async () => {
    const { app, storage } = buildAgentApp(standIn);
    storage.openRequest.mockImplementation(openedRequestWithoutAccess);

    for (const [tool, args] of [
      ["list_leagues", {}],
      ["get_standings", { leagueKey: AGENT_LEAGUE }],
      ["search_players", { leagueKey: AGENT_LEAGUE }],
    ] as const) {
      const answer = await callTool(app, tool, args);
      expect(answer.isError).toBe(true);
      expect(answer.body).toMatchObject(INVITE_ONLY);
    }
    expect(await standIn.requests()).toEqual([]);
  });

  it("refuses the owner's Basketball Monster tools too", async () => {
    const fetch = csvFetch();
    const { app, storage } = buildAgentApp(standIn, { projections: { fetch } });
    storage.openRequest.mockImplementation(openedRequestWithoutAccess);

    const answer = await callTool(app, "get_projections", { leagueKey: AGENT_LEAGUE });

    expect(answer.body).toMatchObject(INVITE_ONLY);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("access is read on every call", () => {
  it("works with a current grant, and stops on the next call once it is revoked", async () => {
    const { app, storage } = buildAgentApp(standIn);
    storage.openRequest
      .mockImplementationOnce(openedRequest)
      .mockImplementationOnce(openedRequestWithoutAccess);

    const granted = await callTool(app, "list_leagues");
    expect(granted.isError).toBe(false);

    const revoked = await callTool(app, "list_leagues");
    expect(revoked.body).toMatchObject(INVITE_ONLY);
    expect(storage.openRequest).toHaveBeenCalledTimes(2);
  });
});
