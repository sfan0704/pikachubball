import { describe, expect, it } from "vitest";
import { cleanToolValue } from "../../../../server/mcp/others-text-step";
import { REPORT_WRITING_RULES } from "../../../../server/mcp/report-writing-rules";

describe("the daily report's writing rules", () => {
  it("reach the agent exactly as written", () => {
    expect(cleanToolValue(REPORT_WRITING_RULES)).toEqual(REPORT_WRITING_RULES);
  });

  it("list the report's six sections in order", () => {
    expect(REPORT_WRITING_RULES.sections.map((section) => section.heading)).toEqual([
      "1. My players",
      "2. Opponent's players",
      "3. Injuries",
      "4. Depth and rotations",
      "5. News",
      "6. This week's actions",
    ]);
  });

  it("stay small beside a section's 60,000 characters of facts", () => {
    expect(JSON.stringify(REPORT_WRITING_RULES).length).toBeLessThan(10_000);
  });
});
