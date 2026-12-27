import { describe, expect, it } from "vitest";
import { AgentCallLimit } from "../../../../server/mcp/agent-call-limit";

describe("the agent call limit", () => {
  it("allows the limit in a minute, then says how long until the window resets", () => {
    let now = 0;
    const limit = new AgentCallLimit(() => now, 2);
    expect(limit.take("u1")).toBeNull();
    now = 15_000;
    expect(limit.take("u1")).toBeNull();
    expect(limit.take("u1")).toBe(45);
    now = 59_999;
    expect(limit.take("u1")).toBe(1);
    now = 60_000;
    expect(limit.take("u1")).toBeNull();
  });

  it("counts each user apart", () => {
    const limit = new AgentCallLimit(() => 0, 1);
    expect(limit.take("u1")).toBeNull();
    expect(limit.take("u2")).toBeNull();
    expect(limit.take("u1")).toBe(60);
  });

  it("drops old windows once many users have called", () => {
    let now = 0;
    const limit = new AgentCallLimit(() => now, 1);
    for (let user = 0; user < 1000; user++) {
      limit.take(`u${user}`);
    }
    now = 60_000;
    expect(limit.take("new")).toBeNull();
    // u0's old window went in the sweep, so it starts afresh.
    expect(limit.take("u0")).toBeNull();
    expect(limit.take("u0")).toBe(60);
  });
});
