import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { AppError, type ErrorCode } from "../../shared/api/errors";
import type { Clock } from "../utils/clock";
import type { Logger } from "../utils/logger";

/** The daily projections file as read, before any parsing. */
export interface ProjectionFile {
  readonly text: string;
  readonly bytes: number;
}

/** What started a check: the Supabase timer or the owner's agent (FAN-192). */
export type CheckStarter = "timer" | "agent";

/** What one check found: a file to compare, or why there was none. */
export type CheckOutcome = "fetched" | "link_rejected" | "unavailable" | "format_rejected";

/** One check as handed to storage; the file fields are null when the fetch failed. */
export interface ProjectionCheck {
  readonly ownerId: string;
  readonly source: "basketball-monster-daily";
  readonly checkedAt: Date;
  readonly startedBy: CheckStarter;
  readonly outcome: CheckOutcome;
  readonly durationMs: number;
  readonly byteSize: number | null;
  readonly file: {
    readonly sha256: string;
    readonly rowCount: number;
    readonly header: string;
    readonly bodyGzip: Buffer;
  } | null;
}

/** What storage did with a check. */
export type RecordedOutcome = "saved" | "unchanged" | Exclude<CheckOutcome, "fetched">;

/** Saves checks, and a snapshot when the file changed; the only writer of projection history. */
export interface ProjectionCheckRecorder {
  /** Records the check; for a fetched file, saves it only if it differs from the latest snapshot. */
  record(check: ProjectionCheck): Promise<RecordedOutcome>;
}

/** Shares the right to run an agent-started check across every server instance. */
export interface ProjectionCheckClaims {
  /** True when the owner's agent claimed no check in the last `minIntervalMs`; claims it. */
  claimAgentCheck(ownerId: string, minIntervalMs: number): Promise<boolean>;
}

/** The collector's answer, safe to show in a public job log: no projection data. */
export interface CollectorResult {
  readonly checkedAt: string;
  readonly outcome: RecordedOutcome;
}

/** What the collector needs; the file reader is FAN-175's, bound to the owner's link. */
export interface ProjectionCollectorDependencies {
  readonly ownerId: string;
  readFile(): Promise<ProjectionFile>;
  readonly recorder: ProjectionCheckRecorder;
  readonly clock: Clock;
  readonly logger: Logger;
}

const FAILED_FETCH: Partial<Record<ErrorCode, Exclude<CheckOutcome, "fetched">>> = {
  PROJECTIONS_LINK_REJECTED: "link_rejected",
  PROJECTIONS_UNAVAILABLE: "unavailable",
  PROJECTIONS_FORMAT_CHANGED: "format_rejected",
};

/** The header line, row count, hash and compressed body of a file. */
export function describeFile(text: string): NonNullable<ProjectionCheck["file"]> {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const header = lines[0]?.trim() ?? "";
  if (header === "") {
    throw new AppError("PROJECTIONS_FORMAT_CHANGED", "The projections file is empty");
  }
  return {
    sha256: createHash("sha256").update(text, "utf8").digest("hex"),
    rowCount: lines.length - 1,
    header,
    bodyGzip: gzipSync(Buffer.from(text, "utf8")),
  };
}

/**
 * One check of the owner's daily projections (FAN-191, FAN-192): read the
 * file, record the check, and keep the file only when it changed. A failed
 * read is recorded too, so gaps in the history are visible; any other error
 * (storage down, a bug) is thrown so the job fails loudly.
 */
export class ProjectionCollector {
  constructor(private readonly dependencies: ProjectionCollectorDependencies) {}

  /** Runs one check, recording what started it, and says what was recorded. */
  async check(startedBy: CheckStarter): Promise<CollectorResult> {
    const { clock, recorder, ownerId, logger } = this.dependencies;
    const startedAt = clock.now();
    const read = await this.readFile();
    const check: ProjectionCheck = {
      ownerId,
      source: "basketball-monster-daily",
      checkedAt: new Date(startedAt),
      startedBy,
      outcome: read.outcome,
      durationMs: Math.max(0, clock.now() - startedAt),
      byteSize: read.byteSize,
      file: read.file,
    };
    const outcome = await recorder.record(check);
    logger.info("projections check", { outcome, startedBy, durationMs: check.durationMs });
    return { checkedAt: check.checkedAt.toISOString(), outcome };
  }

  private async readFile(): Promise<Pick<ProjectionCheck, "outcome" | "byteSize" | "file">> {
    try {
      const file = await this.dependencies.readFile();
      return { outcome: "fetched", byteSize: file.bytes, file: describeFile(file.text) };
    } catch (error) {
      const outcome = error instanceof AppError ? FAILED_FETCH[error.code] : undefined;
      if (outcome === undefined) {
        throw error;
      }
      return { outcome, byteSize: null, file: null };
    }
  }
}
