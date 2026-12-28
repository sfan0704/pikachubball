import { readFileSync } from "node:fs";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildAgentApp, callTool, startStandIn, type StandIn } from "../../support/agent-tools";
import { fixedClock } from "../../support/clock";
import { silentLogger } from "../../support/dependencies";
import { AppError } from "../../../shared/api/errors";
import { AgentProjectionCheck } from "../../../server/services/agent-projection-check";
import {
  ProjectionCollector,
  type ProjectionCheck,
} from "../../../server/services/projection-collector";

const CSV = readFileSync("tests/backend/fixtures/basketball-monster/daily-projections.csv", "utf8");

let standIn: StandIn;

beforeAll(async () => {
  standIn = await startStandIn();
});

afterAll(() => new Promise<void>((resolve) => standIn.server.close(() => resolve())));

beforeEach(() => standIn.scenario("ok"));

/** The real check over a made-up file, with storage and the claim kept in memory. */
function checkOver(readFile: () => Promise<{ text: string; bytes: number }>) {
  const recorded: ProjectionCheck[] = [];
  let claims = 0;
  const collector = new ProjectionCollector({
    ownerId: "user-1",
    readFile,
    recorder: {
      record: async (check) => {
        recorded.push(check);
        if (check.outcome !== "fetched") {
          return check.outcome;
        }
        return recorded.length === 1 ? "saved" : "unchanged";
      },
    },
    clock: fixedClock("2026-12-28T16:00:00.000Z"),
    logger: silentLogger,
  });
  const check = new AgentProjectionCheck({
    ownerId: "user-1",
    collector,
    claims: { claimAgentCheck: async () => claims++ % 2 === 0 },
  });
  return { check, recorded };
}

const csvFetch = () => vi.fn(async () => new Response(CSV)) as unknown as typeof fetch;

async function listedTools(app: ReturnType<typeof buildAgentApp>["app"]) {
  const response = await request(app)
    .post("/mcp")
    .set("Accept", "application/json, text/event-stream")
    .set("Authorization", "Bearer agent-token")
    .send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  return response.body.result.tools as { name: string; annotations: Record<string, unknown> }[];
}

describe("check_basketball_monster_projections", () => {
  it("is listed for the owner's agent and says it saves", async () => {
    const { check } = checkOver(async () => ({ text: CSV, bytes: CSV.length }));
    const { app } = buildAgentApp(standIn, {
      projections: { fetch: csvFetch() },
      projectionCheck: check,
    });
    const tool = (await listedTools(app)).find(
      (entry) => entry.name === "check_basketball_monster_projections"
    );
    expect(tool?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
  });

  it("is not listed for another user's agent", async () => {
    const { check } = checkOver(async () => ({ text: CSV, bytes: CSV.length }));
    const { app } = buildAgentApp(standIn, {
      projections: { fetch: csvFetch(), ownerUserId: "someone-else" },
      projectionCheck: check,
    });
    expect((await listedTools(app)).map((entry) => entry.name)).not.toContain(
      "check_basketball_monster_projections"
    );
    const { isError } = await callTool(app, "check_basketball_monster_projections");
    expect(isError).toBe(true);
  });

  it("records an agent-started check and answers only the result, then refuses a quick repeat", async () => {
    const { check, recorded } = checkOver(async () => ({ text: CSV, bytes: CSV.length }));
    const { app } = buildAgentApp(standIn, {
      projections: { fetch: csvFetch() },
      projectionCheck: check,
    });

    const first = await callTool(app, "check_basketball_monster_projections");
    expect(first.isError).toBe(false);
    expect(first.body).toMatchObject({ result: "changed", checkedAt: "2026-12-28T16:00:00.000Z" });
    expect(recorded.map((entry) => entry.startedBy)).toEqual(["agent"]);
    expect(JSON.stringify(first.body)).not.toContain("Schroder");

    const second = await callTool(app, "check_basketball_monster_projections");
    expect(second.body).toMatchObject({ result: "checked-recently", retryAfterSeconds: 300 });
    expect(recorded).toHaveLength(1);
  });

  it("answers a failed fetch as its result, recorded like the timer's", async () => {
    const { check, recorded } = checkOver(async () => {
      throw new AppError("PROJECTIONS_UNAVAILABLE", "down");
    });
    const { app } = buildAgentApp(standIn, {
      projections: { fetch: csvFetch() },
      projectionCheck: check,
    });
    const answer = await callTool(app, "check_basketball_monster_projections");
    expect(answer.body).toMatchObject({ result: "unavailable" });
    expect(recorded[0]).toMatchObject({ startedBy: "agent", outcome: "unavailable" });
  });
});
