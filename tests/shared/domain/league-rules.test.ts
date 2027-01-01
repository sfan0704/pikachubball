import { describe, expect, it } from "vitest";
import { addUsage } from "../../../shared/domain";

const CAPS = {
  weeklyAddLimit: { kind: "limited", cap: 4 },
  seasonAddLimit: { kind: "limited", cap: 60 },
} as const;

describe("addUsage", () => {
  it("gives adds used, the cap and what is left for the week and the season", () => {
    expect(addUsage({ addsThisWeek: { week: 9, used: 1 }, addsThisSeason: 20 }, CAPS)).toEqual({
      thisWeek: { week: 9, used: 1, cap: 4, left: 3 },
      thisSeason: { used: 20, cap: 60, left: 40 },
    });
  });

  it("never leaves fewer than none", () => {
    const usage = addUsage({ addsThisWeek: { week: 9, used: 5 }, addsThisSeason: 60 }, CAPS);
    expect(usage.thisWeek?.left).toBe(0);
    expect(usage.thisSeason?.left).toBe(0);
  });

  it("keeps an unknown cap or count unknown", () => {
    expect(
      addUsage(
        { addsThisWeek: { week: 9, used: 1 }, addsThisSeason: null },
        { ...CAPS, weeklyAddLimit: { kind: "unlimited" } }
      )
    ).toEqual({ thisWeek: { week: 9, used: 1, cap: null, left: null }, thisSeason: null });
  });
});
