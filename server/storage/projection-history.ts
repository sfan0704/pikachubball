import { gunzipSync } from "node:zlib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ValidationError } from "../../shared/api/errors";
import {
  normalizeNbaTeam,
  slateDateOf,
  type SlateDate,
  type TeamGameDates,
} from "../../shared/domain";
import type { DailyProjection } from "../fantasy/basketball-monster/basketball-monster-source";
import { parseDailyProjections } from "../fantasy/basketball-monster/daily-projections-parser";

/** The longest range one read covers; the database refuses longer ones too. */
export const MAX_HISTORY_DAYS = 31;

/** The most snapshots one read returns; the database's own cap. */
export const MAX_SNAPSHOTS_PER_READ = 200;

/** The most checks one read returns; the database's own cap (31 days of 10-minute checks is about 4,500). */
export const MAX_CHECKS_PER_READ = 5000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A half-open time range: from included, to excluded. */
export interface HistoryRange {
  readonly from: Date;
  readonly to: Date;
}

/** One scheduled check of the daily file. */
export interface ProjectionCheckRecord {
  /** ISO 8601, UTC. */
  readonly checkedAt: string;
  readonly outcome: "saved" | "unchanged" | "link_rejected" | "unavailable" | "format_rejected";
  /** The snapshot the fetched file matched or created; null when the fetch failed. */
  readonly snapshotId: string | null;
}

/** One saved version of the daily file, parsed, with the slate it is for. */
export interface ProjectionSnapshotRecord {
  readonly id: string;
  /** When the collector fetched it (ISO 8601, UTC). */
  readonly fetchedAt: string;
  readonly sha256: string;
  readonly header: string;
  readonly rowCount: number;
  /** The slate's Eastern date from the file's games, never from the fetch time alone. */
  readonly slate: SlateDate;
  readonly projections: readonly DailyProjection[];
}

/** What one read returned, and whether it stopped at the per-read cap (read again from the last time). */
export interface HistoryPage<Item> {
  readonly items: readonly Item[];
  readonly limitReached: boolean;
}

/** One stored snapshot a read could not use, named so the answer can report it (FAN-262). */
export interface SkippedSnapshotRecord {
  /** Null when the stored row's id itself is unreadable. */
  readonly id: string | null;
  /** When the collector fetched it (ISO 8601, UTC); null when that is unreadable too. */
  readonly fetchedAt: string | null;
  /** Why it was skipped, in words an agent can repeat. */
  readonly reason: string;
}

/**
 * One snapshot read: the usable snapshots, the stored rows skipped as
 * unreadable, and the fetch time of the last row read (kept or skipped), so
 * paging follows rows read, not rows kept.
 */
export interface SnapshotPage extends HistoryPage<ProjectionSnapshotRecord> {
  readonly skipped: readonly SkippedSnapshotRecord[];
  readonly lastReadAt: string | null;
}

const timestampSchema = z.string().transform((value, context) => {
  const time = Date.parse(value);
  if (Number.isNaN(time)) {
    context.addIssue({ code: "custom", message: "not a timestamp" });
    return z.NEVER;
  }
  return new Date(time).toISOString();
});

const checkRowSchema = z.object({
  checked_at: timestampSchema,
  outcome: z.enum(["saved", "unchanged", "link_rejected", "unavailable", "format_rejected"]),
  snapshot_id: z.string().uuid().nullable(),
});

const snapshotRowSchema = z.object({
  id: z.string().uuid(),
  fetched_at: timestampSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  header: z.string().min(1),
  row_count: z.number().int().nonnegative(),
  body_gzip_base64: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),
});

function storageFailure(operation: string, error: unknown): Error {
  const code =
    typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
  return new Error(`Supabase ${operation} failed (${code})`);
}

/** Refuses what the database would refuse, before asking it. */
function checkedRange({ from, to }: HistoryRange): { p_from: string; p_to: string } {
  const span = to.getTime() - from.getTime();
  if (Number.isNaN(span) || span <= 0 || span > MAX_HISTORY_DAYS * DAY_MS) {
    throw new ValidationError(
      `The range must be in order and at most ${MAX_HISTORY_DAYS} days long`
    );
  }
  return { p_from: from.toISOString(), p_to: to.toISOString() };
}

/** A stored row's string field, or null when the row doesn't carry a readable one. */
function stringField(row: unknown, field: string): string | null {
  if (typeof row !== "object" || row === null || !(field in row)) {
    return null;
  }
  const value = (row as Record<string, unknown>)[field];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** The fetch time a paging cursor can advance past, from the last row read. */
function lastReadAtOf(row: unknown): string | null {
  const fetchedAt = stringField(row, "fetched_at");
  if (fetchedAt === null || Number.isNaN(Date.parse(fetchedAt))) {
    return null;
  }
  return new Date(Date.parse(fetchedAt)).toISOString();
}

/** One unreadable stored row, named by what can still be read from it. */
function skippedOf(row: unknown, failure: unknown): SkippedSnapshotRecord {
  // The parser words a current format change as the file having changed; a
  // stored row failing to read back is not that, so drop the middle part.
  const detail = (
    failure instanceof Error ? failure.message : "unreadable stored snapshot"
  ).replace(/^Basketball Monster's file changed: /, "");
  return {
    id: stringField(row, "id"),
    fetchedAt: lastReadAtOf(row),
    reason: `stored snapshot could not be read: ${detail}`,
  };
}

/** The file writes an away game as `@BOS` and a home game as `BOS`. */
function opponentTeam(opponent: string): string {
  return normalizeNbaTeam(opponent.replace(/^@/, ""));
}

/**
 * The owner's Basketball Monster history, read with the owner's agent token
 * through `read_projection_checks` and `read_projection_snapshots`. The
 * database answers only for the token's own user and only while its session
 * is live; anyone else gets empty pages. Each read covers at most 31 days.
 */
export class SupabaseProjectionHistory {
  constructor(private readonly client: SupabaseClient) {}

  /** The checks in the range, oldest first. */
  async readChecks(range: HistoryRange): Promise<HistoryPage<ProjectionCheckRecord>> {
    const { data, error } = await this.client.rpc("read_projection_checks", checkedRange(range));
    if (error) {
      throw storageFailure("projection checks read", error);
    }
    const rows = z.array(checkRowSchema).parse(data);
    return {
      items: rows.map((row) => ({
        checkedAt: row.checked_at,
        outcome: row.outcome,
        snapshotId: row.snapshot_id,
      })),
      limitReached: rows.length >= MAX_CHECKS_PER_READ,
    };
  }

  /**
   * The snapshots fetched in the range, oldest first and at most 200, each
   * unzipped, parsed and dated against `schedule`: Yahoo's NBA schedule or
   * game logs covering the day before to the day after each fetch.
   */
  async readSnapshots(
    range: HistoryRange,
    schedule: readonly TeamGameDates[]
  ): Promise<SnapshotPage> {
    const { data, error } = await this.client.rpc("read_projection_snapshots", {
      ...checkedRange(range),
      p_limit: MAX_SNAPSHOTS_PER_READ,
    });
    if (error) {
      throw storageFailure("projection snapshots read", error);
    }
    // Per-row isolation (FAN-262): one unreadable stored snapshot is skipped
    // and reported, never allowed to fail the whole range. The raw row stays
    // in storage untouched.
    const rows = z.array(z.unknown()).parse(data);
    const items: ProjectionSnapshotRecord[] = [];
    const skipped: SkippedSnapshotRecord[] = [];
    for (const raw of rows) {
      try {
        const row = snapshotRowSchema.parse(raw);
        const text = gunzipSync(Buffer.from(row.body_gzip_base64, "base64")).toString("utf8");
        const projections = parseDailyProjections(text);
        const matchups = projections.map(({ nbaTeam, opponent }) => ({
          team: nbaTeam,
          opponent: opponentTeam(opponent),
        }));
        items.push({
          id: row.id,
          fetchedAt: row.fetched_at,
          sha256: row.sha256,
          header: row.header,
          rowCount: row.row_count,
          slate: slateDateOf(Date.parse(row.fetched_at), matchups, schedule),
          projections,
        });
      } catch (failure) {
        skipped.push(skippedOf(raw, failure));
      }
    }
    return {
      items,
      skipped,
      lastReadAt: lastReadAtOf(rows.at(-1)),
      limitReached: rows.length >= MAX_SNAPSHOTS_PER_READ,
    };
  }
}
