import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseDailyProjections } from "../../../server/fantasy/basketball-monster/daily-projections-parser";
import type { SupabaseProjectionHistory } from "../../../server/storage/projection-history";
import {
  AGENT_LEAGUE,
  buildAgentApp,
  callTool,
  startStandIn,
  type StandIn,
} from "../../support/agent-tools";

const CSV = readFileSync("tests/backend/fixtures/basketball-monster/daily-projections.csv", "utf8");

let standIn: StandIn;

beforeAll(async () => {
  standIn = await startStandIn();
});

afterAll(() => new Promise<void>((resolve) => standIn.server.close(() => resolve())));

beforeEach(() => standIn.scenario("ok"));

function owner() {
  const readSnapshots = vi.fn<SupabaseProjectionHistory["readSnapshots"]>(async () => ({
    items: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        fetchedAt: "2026-11-07T15:00:00.000Z",
        sha256: "0".repeat(64),
        header: "id,full_name",
        rowCount: 0,
        slate: { date: "2026-11-07" },
        projections: parseDailyProjections(CSV),
      },
    ],
    skipped: [],
    lastReadAt: "2026-11-07T15:00:00.000Z",
    limitReached: false,
  }));
  const clients: SupabaseClient[] = [];
  const projectionHistory = (client: SupabaseClient) => {
    clients.push(client);
    return { readChecks: vi.fn(), readSnapshots } as unknown as SupabaseProjectionHistory;
  };
  const fetch = vi.fn() as unknown as typeof globalThis.fetch;
  const { app } = buildAgentApp(standIn, { projections: { fetch }, projectionHistory });
  return { app, readSnapshots, clients, fetch };
}

describe("get_projection_history, view accuracy", () => {
  it("judges the league's rostered players from the owner's history, without reading Basketball Monster", async () => {
    const { app, readSnapshots, clients, fetch } = owner();
    const { isError, body } = await callTool(app, "get_projection_history", {
      leagueKey: AGENT_LEAGUE,
      view: "accuracy",
      from: "2026-11-01",
      to: "2026-11-10",
    });

    expect(isError).toBe(false);
    expect(clients).toHaveLength(1);
    expect(readSnapshots).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    expect(body).toMatchObject({
      source: "Yahoo Fantasy + Basketball Monster",
      leagueKey: AGENT_LEAGUE,
      from: "2026-11-01",
      to: "2026-11-10",
      snapshot: "lastBeforeTipOff",
      players: { rosterComplete: true, added: 0 },
      snapshots: { read: 1, undated: 0, complete: true },
      smallSample: true,
    });
    const players = body.players as { rostered: number };
    expect(players.rostered).toBeGreaterThan(25);
    // The made-up file matches one recorded player who played on its slate.
    expect(body.scoredGames).toBe(1);
    expect(body.datesWithoutSnapshot).not.toContain("2026-11-07");
  });

  it("isn't listed for another user's agent", async () => {
    const { app } = buildAgentApp(standIn, {
      projections: { fetch: vi.fn() as unknown as typeof fetch, ownerUserId: "someone-else" },
    });
    const { isError } = await callTool(app, "get_projection_history", {
      leagueKey: AGENT_LEAGUE,
      view: "accuracy",
    });
    expect(isError).toBe(true);
  });
});
