import pg from "pg";
import { z } from "zod";
import type {
  ProjectionCheck,
  ProjectionCheckRecorder,
  RecordedOutcome,
} from "../services/projection-collector";
import { SUPABASE_ROOT_CA } from "./supabase-root-ca";

const recordedOutcomeSchema = z.object({
  outcome: z.enum(["saved", "unchanged", "link_rejected", "unavailable", "format_rejected"]),
});

/** The part of a database connection the recorder uses. */
export interface RecorderConnection {
  query(text: string, values: unknown[]): Promise<{ rows: unknown[] }>;
  end(): Promise<void>;
}

/** Opens one database connection; a function so tests can hand in their own client. */
export type ConnectRecorder = () => Promise<RecorderConnection>;

/**
 * A connection as the `projections_recorder` role, which can run one function and nothing else.
 * The certificate is checked against Supabase's root CA. `sslmode` is dropped from the URL
 * because pg lets the URL's TLS settings replace the `ssl` option.
 */
export function connectAsRecorder(connectionString: string): ConnectRecorder {
  const url = new URL(connectionString);
  url.searchParams.delete("sslmode");
  return async () => {
    const client = new pg.Client({
      connectionString: url.toString(),
      ssl: { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true },
      connectionTimeoutMillis: 10_000,
    });
    await client.connect();
    return client;
  };
}

/**
 * Records checks through `record_projection_check`, which compares the hash
 * with the owner's latest snapshot and saves the file only when it changed.
 * One connection per check: the job runs about 144 times a day.
 */
export class PostgresProjectionCheckRecorder implements ProjectionCheckRecorder {
  constructor(private readonly connect: ConnectRecorder) {}

  /** Records one check and returns what the database did with it. */
  async record(check: ProjectionCheck): Promise<RecordedOutcome> {
    const client = await this.connect();
    try {
      const result = await client.query(
        `select public.record_projection_check($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) as outcome`,
        [
          check.ownerId,
          check.source,
          check.checkedAt.toISOString(),
          check.outcome,
          check.durationMs,
          check.byteSize,
          check.file?.sha256 ?? null,
          check.file?.rowCount ?? null,
          check.file?.header ?? null,
          check.file?.bodyGzip ?? null,
        ]
      );
      return recordedOutcomeSchema.parse(result.rows[0]).outcome;
    } finally {
      await client.end();
    }
  }
}
