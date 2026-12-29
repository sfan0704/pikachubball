import { describe, expect, it } from "vitest";
import { AgentCallLimit } from "../../../../server/mcp/agent-call-limit";
import type { AgentToolDependencies } from "../../../../server/mcp/agent-tool";
import { projectionToolsFor } from "../../../../server/mcp/mcp-endpoint";

const OWNER = "owner-1";

const CHECK = { run: async () => ({ ran: true, checkedAt: "", outcome: "unchanged" }) as const };

function dependencies(
  projections: boolean,
  check: NonNullable<AgentToolDependencies["projections"]>["check"] = null
): AgentToolDependencies {
  return {
    appOrigin: "https://basketball.example.test",
    callLimit: new AgentCallLimit(() => 0),
    createFantasyDataSource: () => {
      throw new Error("not used");
    },
    createDailyStatsSource: null,
    projections: projections
      ? {
          ownerUserId: OWNER,
          source: { getDailyProjections: async () => ({ fetchedAt: "", players: [] }) },
          callLimit: new AgentCallLimit(() => 0, 10),
          check,
        }
      : null,
  };
}

function caller(userId: string, agentClientId: string | null) {
  return {
    user: { userId, yahooGuid: "guid", displayName: null, email: null },
    agentClientId,
  };
}

describe("projectionToolsFor", () => {
  it("gives the owner's agent the reading tools", () => {
    expect(
      projectionToolsFor(caller(OWNER, "agent"), dependencies(true)).map((t) => t.name)
    ).toEqual([
      "get_projections",
      "get_projected_matchup",
      "get_projection_changes",
      "get_projection_accuracy",
    ]);
  });

  it("adds check_basketball_monster_projections, marked as saving, once the recorder is configured", () => {
    const tools = projectionToolsFor(caller(OWNER, "agent"), dependencies(true, CHECK));
    expect(tools.map((t) => t.name)).toEqual([
      "get_projections",
      "get_projected_matchup",
      "get_projection_changes",
      "get_projection_accuracy",
      "check_basketball_monster_projections",
    ]);
    expect(tools.map((t) => t.savesData === true)).toEqual([false, false, false, false, true]);
  });

  it("never gives check_basketball_monster_projections to another user's agent", () => {
    expect(projectionToolsFor(caller("user-2", "agent"), dependencies(true, CHECK))).toEqual([]);
  });

  it.each([
    ["another user's agent", caller("user-2", "agent"), true],
    ["the owner without an agent token", caller(OWNER, null), true],
    ["the owner when not configured", caller(OWNER, "agent"), false],
  ])("gives %s none", (_, who, configured) => {
    expect(projectionToolsFor(who, dependencies(configured))).toEqual([]);
  });
});
