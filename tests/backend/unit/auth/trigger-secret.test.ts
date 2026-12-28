import { describe, expect, it } from "vitest";
import { acceptTriggerSecret } from "../../../../server/http/auth/trigger-secret";
import { UnauthorizedError } from "../../../../shared/api/errors";

const SECRET = "made-up-trigger-secret-0123456789abcdef";

describe("acceptTriggerSecret", () => {
  it("accepts the timer's secret", async () => {
    await expect(acceptTriggerSecret(SECRET)(SECRET)).resolves.toBeUndefined();
  });

  it("refuses any other token, of any length", async () => {
    const check = acceptTriggerSecret(SECRET);
    await expect(check(`${SECRET}x`)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(check("short")).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("refuses everything without a secret", async () => {
    await expect(acceptTriggerSecret(null)(SECRET)).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
