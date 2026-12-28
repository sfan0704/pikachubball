import { describe, expect, it, vi } from "vitest";
import {
  AGENT_CHECK_MIN_GAP_MS,
  AgentProjectionCheck,
} from "../../../../server/services/agent-projection-check";

const RESULT = { checkedAt: "2026-12-28T16:00:00.000Z", outcome: "unchanged" } as const;

function checkWith(claimed: boolean) {
  const check = vi.fn(async (_startedBy: string) => RESULT);
  const claimAgentCheck = vi.fn(async (_ownerId: string, _gapMs: number) => claimed);
  const agentCheck = new AgentProjectionCheck({
    ownerId: "owner-1",
    collector: { check },
    claims: { claimAgentCheck },
  });
  return { agentCheck, check, claimAgentCheck };
}

describe("AgentProjectionCheck", () => {
  it("claims the owner's next check, runs it as started by the agent and passes on the result", async () => {
    const { agentCheck, check, claimAgentCheck } = checkWith(true);
    await expect(agentCheck.run()).resolves.toEqual({ ran: true, ...RESULT });
    expect(claimAgentCheck).toHaveBeenCalledWith("owner-1", AGENT_CHECK_MIN_GAP_MS);
    expect(check).toHaveBeenCalledWith("agent");
  });

  it("fetches nothing when a check ran within the gap", async () => {
    const { agentCheck, check } = checkWith(false);
    await expect(agentCheck.run()).resolves.toEqual({
      ran: false,
      outcome: "checked-recently",
      retryAfterSeconds: 300,
    });
    expect(check).not.toHaveBeenCalled();
  });
});
