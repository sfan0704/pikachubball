import { describe, expect, it, vi } from "vitest";
import { requireAgentLeague } from "../../../../server/mcp/agent-access";
import type { OwnerScopedStorage } from "../../../../server/storage/yahoo-token-storage";

/** User A's agent: A owns league 466.l.1; user B owns 466.l.2. */
function agentOfA() {
  const ownsLeague = vi.fn(async (leagueKey: string) => leagueKey === "466.l.1");
  return { ownsLeague, context: { storage: { ownsLeague } as unknown as OwnerScopedStorage } };
}

describe("an agent's league and team keys", () => {
  it("reads its own user's league and any team in it", async () => {
    const { context } = agentOfA();
    await expect(requireAgentLeague(context, "466.l.1")).resolves.toEqual({
      leagueKey: "466.l.1",
      teamKey: null,
    });
    await expect(requireAgentLeague(context, "466.l.1", "466.l.1.t.7")).resolves.toEqual({
      leagueKey: "466.l.1",
      teamKey: "466.l.1.t.7",
    });
  });

  it("gets FORBIDDEN for another user's league and its teams", async () => {
    const { context } = agentOfA();
    await expect(requireAgentLeague(context, "466.l.2")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(requireAgentLeague(context, "466.l.2", "466.l.2.t.1")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it.each([
    ["another league's team under its own league", "466.l.2.t.1"],
    ["a team key that only starts like its league", "466.l.10.t.1"],
    ["a team key with something after it", "466.l.1.t.1.x"],
    ["a team key with no team number", "466.l.1.t."],
  ])("gets FORBIDDEN for %s, without asking the database", async (_case, teamKey) => {
    const { context, ownsLeague } = agentOfA();
    await expect(requireAgentLeague(context, "466.l.1", teamKey)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(ownsLeague).not.toHaveBeenCalled();
  });

  it("refuses a key that isn't a league key", async () => {
    const { context, ownsLeague } = agentOfA();
    await expect(requireAgentLeague(context, "466.l.1' or 1=1")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(ownsLeague).not.toHaveBeenCalled();
  });
});
