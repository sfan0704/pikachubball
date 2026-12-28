import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../server/http/app";
import { createAppErrorHandler } from "../../../server/http/composition-root";
import { UnauthorizedError } from "../../../shared/api/errors";
import type { ServerDependencies } from "../../../server/http/dependencies";
import { buildTestDependencies } from "../../support/dependencies";

function appWith(overrides: Partial<ServerDependencies>) {
  const dependencies = buildTestDependencies(overrides);
  const app = createApp(dependencies);
  app.use(createAppErrorHandler(dependencies));
  return { app, origin: dependencies.config.auth.appOrigin };
}

const RESULT = { checkedAt: "2026-01-15T12:00:00.000Z", outcome: "saved" } as const;

describe("POST /api/internal/projections/check", () => {
  it("runs one timer check and answers only the outcome", async () => {
    const check = vi.fn(async (_startedBy: string) => RESULT);
    const checkTriggerSecret = vi.fn(async () => undefined);
    const { app, origin } = appWith({ projectionCollector: { check }, checkTriggerSecret });
    const response = await request(app)
      .post("/api/internal/projections/check")
      .set("Origin", origin)
      .set("Authorization", "Bearer timer-secret");
    expect(response.status).toBe(200);
    expect(response.body).toEqual(RESULT);
    expect(checkTriggerSecret).toHaveBeenCalledWith("timer-secret");
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith("timer");
  });

  it("refuses a request without a token or with a refused token, and checks nothing", async () => {
    const check = vi.fn(async () => RESULT);
    const { app, origin } = appWith({
      projectionCollector: { check },
      checkTriggerSecret: async () => {
        throw new UnauthorizedError("This caller may not start a projections check");
      },
    });
    const missing = await request(app)
      .post("/api/internal/projections/check")
      .set("Origin", origin);
    const refused = await request(app)
      .post("/api/internal/projections/check")
      .set("Origin", origin)
      .set("Authorization", "Bearer other-token");
    expect(missing.status).toBe(401);
    expect(refused.status).toBe(401);
    expect(check).not.toHaveBeenCalled();
  });

  it("doesn't exist when the collector isn't configured", async () => {
    const checkTriggerSecret = vi.fn(async () => undefined);
    const { app, origin } = appWith({ projectionCollector: null, checkTriggerSecret });
    const response = await request(app)
      .post("/api/internal/projections/check")
      .set("Origin", origin)
      .set("Authorization", "Bearer timer-secret");
    expect(response.status).toBe(404);
    expect(checkTriggerSecret).not.toHaveBeenCalled();
  });

  it("is refused from another origin, like every state-changing request", async () => {
    const check = vi.fn(async () => RESULT);
    const { app } = appWith({
      projectionCollector: { check },
      checkTriggerSecret: async () => undefined,
    });
    const response = await request(app)
      .post("/api/internal/projections/check")
      .set("Origin", "https://elsewhere.test")
      .set("Authorization", "Bearer timer-secret");
    expect(response.status).toBe(403);
    expect(check).not.toHaveBeenCalled();
  });
});
