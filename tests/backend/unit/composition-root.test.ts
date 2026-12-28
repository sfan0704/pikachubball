import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import {
  createAppErrorHandler,
  createServerDependencies,
} from "../../../server/http/composition-root";
import { SupabaseOwnerStorage } from "../../../server/storage/supabase-owner-storage";
import { buildTestConfig, buildTestDependencies } from "../../support/dependencies";

describe("createServerDependencies", () => {
  it("gives every collaborator the configuration it needs", () => {
    const config = buildTestConfig();
    const dependencies = createServerDependencies(config);

    expect(dependencies.config).toBe(config);
    expect(typeof dependencies.logger.info).toBe("function");
    expect(typeof dependencies.createSupabaseClient).toBe("function");
    expect(typeof dependencies.createYahooClient).toBe("function");
  });

  it("wires the owner's Basketball Monster source when it is configured", () => {
    const link = new URL("https://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up");
    const dependencies = createServerDependencies(
      buildTestConfig({ basketballMonster: { ownerUserId: "owner-1", projectionsLink: link } })
    );
    expect(dependencies.basketballMonster?.ownerUserId).toBe("owner-1");
    expect(typeof dependencies.basketballMonster?.source.getDailyProjections).toBe("function");
  });

  it("starts with the Basketball Monster tools off and warns when their setup is half done", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dependencies = createServerDependencies(
      buildTestConfig({ basketballMonsterProblem: "BBM_PROJECTIONS_URL isn't set" })
    );
    expect(dependencies.basketballMonster).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain(
      "Basketball Monster tools are off: BBM_PROJECTIONS_URL isn't set"
    );
    warn.mockRestore();
  });

  it("warns once when the recorder connection is set but left off", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dependencies = createServerDependencies(
      buildTestConfig({
        projectionsRecorderProblem: "PROJECTIONS_RECORDER_DATABASE_URL needs BBM_PROJECTIONS_URL",
      })
    );
    expect(dependencies.projectionCollector).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("Projections collector is off");
    warn.mockRestore();
  });

  it("warns once when the trigger secret is set but ignored", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    createServerDependencies(
      buildTestConfig({ projectionsTriggerProblem: "PROJECTIONS_TRIGGER_SECRET must be longer" })
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("Projections trigger secret is ignored");
    warn.mockRestore();
  });

  it("lets the configured trigger secret start a projections check", async () => {
    const secret = "made-up-trigger-secret-0123456789abcdef";
    const dependencies = createServerDependencies(
      buildTestConfig({ projectionsTriggerSecret: secret })
    );
    await expect(dependencies.checkWorkflowToken(secret)).resolves.toBeUndefined();
  });

  it("builds the projections collector only with the owner's link and the recorder connection", () => {
    const basketballMonster = {
      ownerUserId: "4f6c2a1e-8b3d-4e5f-9a0b-1c2d3e4f5a6b",
      projectionsLink: new URL(
        "https://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up"
      ),
    };
    const recorder =
      "postgresql://projections_recorder.ref:made-up@pooler.example.test:6543/postgres?sslmode=require";

    expect(createServerDependencies(buildTestConfig()).projectionCollector).toBeNull();
    expect(
      createServerDependencies(buildTestConfig({ basketballMonster })).projectionCollector
    ).toBeNull();
    expect(
      createServerDependencies(
        buildTestConfig({ basketballMonster, projectionsRecorderDatabaseUrl: recorder })
      ).projectionCollector
    ).not.toBeNull();
  });

  it("reads the real clock unless local mode fixes the time", () => {
    const fixed = Date.parse("2026-11-11T20:00:00.000Z");

    const real = createServerDependencies(buildTestConfig()).clock.now();
    const local = createServerDependencies(
      buildTestConfig({ localStack: true, localDailyStats: "fixture", localFixedTime: fixed })
    );

    expect(Math.abs(real - Date.now())).toBeLessThan(60_000);
    expect(local.clock.now()).toBe(fixed);
    expect(local.clock.now()).toBe(fixed);
  });

  it("builds owner-scoped storage with the configured encryption key", () => {
    const dependencies = createServerDependencies(buildTestConfig());
    const client = {} as never;

    const storage = dependencies.createOwnerStorage(client, "owner-1");

    expect(storage).toBeInstanceOf(SupabaseOwnerStorage);
  });

  it("refuses an encryption key that is not 32 bytes", () => {
    expect(() => createServerDependencies(buildTestConfig({ encryptionKey: "abcd" }))).toThrow(
      /64 hexadecimal characters/
    );
  });

  it("builds a Supabase client for the request from the auth configuration", () => {
    const dependencies = createServerDependencies(buildTestConfig());
    const req = { headers: {} } as Request;
    const res = { append: vi.fn() } as unknown as Response;

    const client = dependencies.createSupabaseClient(req, res);

    expect(typeof client.auth.getUser).toBe("function");
  });

  it("refuses to create a Yahoo client when the Yahoo app is not configured", async () => {
    const dependencies = createServerDependencies(
      buildTestConfig({
        yahoo: {
          ...buildTestConfig().yahoo,
          clientId: null,
          clientSecret: null,
          providerRedirectUri: null,
        },
      })
    );

    await expect(
      dependencies.createYahooClient("user-1", {} as never, () => undefined)
    ).rejects.toThrow(/credentials are not configured/);
  });
});

describe("createAppErrorHandler", () => {
  function respondTo(nodeEnv: "development" | "production") {
    const dependencies = buildTestDependencies({ config: buildTestConfig({ nodeEnv }) });
    const handler = createAppErrorHandler(dependencies);
    const json = vi.fn();
    const res = { status: vi.fn().mockReturnThis(), json } as unknown as Response;
    handler(new Error("boom"), { requestId: "r1" } as unknown as Request, res, vi.fn());
    return json.mock.calls[0][0];
  }

  it("shows the message and stack of unexpected errors only in development", () => {
    expect(respondTo("development").details).toMatchObject({ message: "boom" });
    expect(respondTo("production")).not.toHaveProperty("details");
  });
});
