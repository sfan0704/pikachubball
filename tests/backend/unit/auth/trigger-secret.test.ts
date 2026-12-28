import { describe, expect, it, vi } from "vitest";
import { acceptTriggerSecret } from "../../../../server/http/auth/trigger-secret";
import { UnauthorizedError } from "../../../../shared/api/errors";

const SECRET = "made-up-trigger-secret-0123456789abcdef";

function refusingWorkflowCheck() {
  return vi.fn(async (_token: string) => {
    throw new UnauthorizedError("Invalid workflow token");
  });
}

describe("acceptTriggerSecret", () => {
  it("accepts the timer's secret without asking the workflow check", async () => {
    const workflowCheck = refusingWorkflowCheck();
    await expect(acceptTriggerSecret(SECRET, workflowCheck)(SECRET)).resolves.toBeUndefined();
    expect(workflowCheck).not.toHaveBeenCalled();
  });

  it("passes any other token, of any length, to the workflow check", async () => {
    const workflowCheck = refusingWorkflowCheck();
    const check = acceptTriggerSecret(SECRET, workflowCheck);
    await expect(check(`${SECRET}x`)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(check("short")).rejects.toBeInstanceOf(UnauthorizedError);
    expect(workflowCheck.mock.calls.map(([token]) => token)).toEqual([`${SECRET}x`, "short"]);
  });

  it("still accepts a valid workflow token when a secret is set", async () => {
    const workflowCheck = vi.fn(async (_token: string) => undefined);
    await expect(
      acceptTriggerSecret(SECRET, workflowCheck)("workflow-token")
    ).resolves.toBeUndefined();
  });

  it("is only the workflow check without a secret", () => {
    const workflowCheck = refusingWorkflowCheck();
    expect(acceptTriggerSecret(null, workflowCheck)).toBe(workflowCheck);
  });
});
