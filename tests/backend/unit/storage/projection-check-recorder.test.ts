import { describe, expect, it, vi } from "vitest";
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
    ]);
  });

  it("refuses an answer it doesn't know and still closes the connection", async () => {
    const client = clientAnswering([{ outcome: "maybe" }]);
    const recorder = new PostgresProjectionCheckRecorder(async () => client);
    await expect(recorder.record(CHECK)).rejects.toThrow();
    expect(client.end).toHaveBeenCalled();
  });
});

describe("connectAsRecorder", () => {
  it("opens one connection with the recorder's connection string and a time limit", async () => {
    await connectAsRecorder(
      "postgresql://projections_recorder.ref:made-up@db.example.test/postgres"
    )();
    expect(pgClients).toEqual([
      {
        options: {
          connectionString:
            "postgresql://projections_recorder.ref:made-up@db.example.test/postgres",
          connectionTimeoutMillis: 10_000,
        },
        connected: true,
      },
    ]);
  });
});
