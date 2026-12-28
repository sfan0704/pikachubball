import { X509Certificate } from "node:crypto";
import { SUPABASE_ROOT_CA } from "../../../../server/storage/supabase-root-ca";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  connectAsRecorder,
  PostgresProjectionCheckRecorder,
} from "../../../../server/storage/projection-check-recorder";

const pgClients = vi.hoisted(() => [] as { options: unknown; connected: boolean }[]);
vi.mock("pg", () => ({
  default: {
    Client: class {
      readonly state: { options: unknown; connected: boolean };
      constructor(options: unknown) {
        this.state = { options, connected: false };
        pgClients.push(this.state);
      }
      async connect() {
        this.state.connected = true;
      }
    },
  },
}));
import type { ProjectionCheck } from "../../../../server/services/projection-collector";

const CHECK: ProjectionCheck = {
  ownerId: "owner-1",
  source: "basketball-monster-daily",
  checkedAt: new Date("2026-12-28T15:07:00.000Z"),
  startedBy: "agent",
  outcome: "fetched",
  durationMs: 250,
  byteSize: 60,
  file: { sha256: "a".repeat(64), rowCount: 2, header: "id,team", bodyGzip: Buffer.from([1, 2]) },
};

function clientAnswering(rows: unknown[]) {
  return {
    query: vi.fn(async (_text: string, _values: unknown[]) => ({ rows })),
    end: vi.fn(async () => undefined),
  };
}

describe("PostgresProjectionCheckRecorder", () => {
  it("calls the recording function with every field and returns its outcome", async () => {
    const client = clientAnswering([{ outcome: "saved" }]);
    const recorder = new PostgresProjectionCheckRecorder(async () => client);
    await expect(recorder.record(CHECK)).resolves.toBe("saved");
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining("record_projection_check"), [
      "owner-1",
      "basketball-monster-daily",
      "2026-12-28T15:07:00.000Z",
      "fetched",
      250,
      60,
      "a".repeat(64),
      2,
      "id,team",
      Buffer.from([1, 2]),
      "agent",
    ]);
    expect(client.end).toHaveBeenCalled();
  });

  it("sends nulls for a failed fetch", async () => {
    const client = clientAnswering([{ outcome: "unavailable" }]);
    const recorder = new PostgresProjectionCheckRecorder(async () => client);
    await recorder.record({ ...CHECK, outcome: "unavailable", byteSize: null, file: null });
    expect(client.query.mock.calls[0]?.[1]).toEqual([
      "owner-1",
      "basketball-monster-daily",
      "2026-12-28T15:07:00.000Z",
      "unavailable",
      250,
      null,
      null,
      null,
      null,
      null,
      "agent",
    ]);
  });

  it("refuses an answer it doesn't know and still closes the connection", async () => {
    const client = clientAnswering([{ outcome: "maybe" }]);
    const recorder = new PostgresProjectionCheckRecorder(async () => client);
    await expect(recorder.record(CHECK)).rejects.toThrow();
    expect(client.end).toHaveBeenCalled();
  });
});

describe("PostgresProjectionCheckRecorder.claimAgentCheck", () => {
  it("asks the claim function with the interval in seconds and returns its answer", async () => {
    const client = clientAnswering([{ claimed: true }]);
    const recorder = new PostgresProjectionCheckRecorder(async () => client);
    await expect(recorder.claimAgentCheck("owner-1", 600_000)).resolves.toBe(true);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("claim_agent_projection_check"),
      ["owner-1", "basketball-monster-daily", 600]
    );
    expect(client.end).toHaveBeenCalled();
  });

  it("refuses an answer that isn't a yes or no and still closes the connection", async () => {
    const client = clientAnswering([{ claimed: null }]);
    const recorder = new PostgresProjectionCheckRecorder(async () => client);
    await expect(recorder.claimAgentCheck("owner-1", 600_000)).rejects.toThrow();
    expect(client.end).toHaveBeenCalled();
  });
});

describe("connectAsRecorder", () => {
  const url = "postgresql://projections_recorder.ref:made-up@db.example.test:6543/postgres";

  beforeEach(() => {
    pgClients.length = 0;
  });

  it("opens one connection that checks the certificate against Supabase's root CA", async () => {
    await connectAsRecorder(`${url}?sslmode=require`)();
    expect(pgClients).toEqual([
      {
        options: {
          connectionString: url,
          ssl: { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true },
          connectionTimeoutMillis: 10_000,
        },
        connected: true,
      },
    ]);
  });

  it("leaves pg with the CA, which a sslmode in the URL would replace", async () => {
    await connectAsRecorder(`${url}?sslmode=require`)();
    const { default: ConnectionParameters } = (await vi.importActual(
      "pg/lib/connection-parameters.js"
    )) as { default: new (config: unknown) => { ssl: unknown } };
    const options = pgClients[0]?.options;
    expect(new ConnectionParameters(options).ssl).toMatchObject({ ca: SUPABASE_ROOT_CA });
    expect(
      new ConnectionParameters({
        ...(options as object),
        connectionString: `${url}?sslmode=require`,
      }).ssl
    ).not.toHaveProperty("ca");
  });
});

describe("SUPABASE_ROOT_CA", () => {
  it("is the Supabase Root 2021 CA", () => {
    const certificate = new X509Certificate(SUPABASE_ROOT_CA);
    expect(certificate.subject).toContain("CN=Supabase Root 2021 CA");
    expect(certificate.fingerprint256).toBe(
      "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA"
    );
  });
});
