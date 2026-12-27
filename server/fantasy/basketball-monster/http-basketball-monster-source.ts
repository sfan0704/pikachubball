import { AppError } from "../../../shared/api/errors";
import type { Clock } from "../../utils/clock";
import type { Logger } from "../../utils/logger";
import type { BasketballMonsterSource, DailyProjections } from "./basketball-monster-source";
import { parseDailyProjections } from "./daily-projections-parser";

/** How long one read of the file may take. */
export const FETCH_TIME_LIMIT_MS = 10_000;

/** The largest file read; the daily file is about 50 kB. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** What the source needs: the owner's link, a fetch, and where to log. */
export interface BasketballMonsterSourceOptions {
  /** The owner's daily projections link; a credential, never logged. */
  readonly link: URL;
  readonly fetch: typeof fetch;
  readonly logger: Logger;
  readonly clock: Clock;
}

function linkRejected(): AppError {
  return new AppError("PROJECTIONS_LINK_REJECTED", "Basketball Monster refused the link");
}

function unavailable(): AppError {
  return new AppError("PROJECTIONS_UNAVAILABLE", "Basketball Monster isn't responding");
}

/** Reads the body up to the size limit; a bigger file isn't the daily file. */
async function cappedText(response: Response): Promise<{ text: string; bytes: number }> {
  if (response.body === null) {
    return { text: "", bytes: 0 };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    bytes += value.byteLength;
    if (bytes > MAX_FILE_BYTES) {
      await reader.cancel();
      throw new AppError(
        "PROJECTIONS_FORMAT_CHANGED",
        "Basketball Monster's file changed: it is larger than 5 MB"
      );
    }
    chunks.push(value);
  }
  return { text: Buffer.concat(chunks).toString("utf8"), bytes };
}

/** A redirect or a refusal means the link no longer works (reset, expired or signed out); anything else is BBM being down. */
function checkStatus(response: Response): void {
  if (response.status >= 300 && response.status < 500) {
    throw linkRejected();
  }
  if (!response.ok) {
    throw unavailable();
  }
  // A signed-out link answers an HTML page instead of the file.
  if ((response.headers.get("content-type") ?? "").toLowerCase().includes("text/html")) {
    throw linkRejected();
  }
}

/** Non-blank lines after the header: the file's row count, for the log line. */
function dataLines(text: string): number {
  return Math.max(0, text.split(/\r?\n/).filter((line) => line.trim() !== "").length - 1);
}

/** One read of the daily file as Basketball Monster sent it, before parsing. */
export interface DailyFileRead {
  /** The file's text; only a successful CSV answer gets this far. */
  readonly text: string;
  readonly status: number;
  readonly bytes: number;
  readonly durationMs: number;
}

/**
 * Reads the owner's daily projections file over HTTPS: one request, no
 * redirects followed, a 10 s limit and a 5 MB cap. A redirect, refusal or
 * HTML page is PROJECTIONS_LINK_REJECTED, no answer or a 5xx is
 * PROJECTIONS_UNAVAILABLE. Writes one log line (host, status, size, data
 * lines, duration and, on failure, the code), never the link or the file.
 */
export async function readDailyFile(
  options: BasketballMonsterSourceOptions
): Promise<DailyFileRead> {
  const { link, logger, clock } = options;
  const started = clock.now();
  const line: Record<string, unknown> = { host: link.host, status: null, bytes: 0 };
  try {
    let response: Response;
    try {
      response = await options.fetch(link, {
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIME_LIMIT_MS),
        headers: { accept: "text/csv" },
      });
    } catch {
      throw unavailable();
    }
    line.status = response.status;
    checkStatus(response);
    const { text, bytes } = await cappedText(response).catch((error: unknown) => {
      throw error instanceof AppError ? error : unavailable();
    });
    line.bytes = bytes;
    line.rows = dataLines(text);
    return { text, status: response.status, bytes, durationMs: clock.now() - started };
  } catch (error) {
    line.code = error instanceof AppError ? error.code : "INTERNAL_ERROR";
    throw error;
  } finally {
    logger.info("basketball monster read", { ...line, durationMs: clock.now() - started });
  }
}

/** Basketball Monster through the owner's link: each call reads the file once and parses it; the source keeps no copy. */
export class HttpBasketballMonsterSource implements BasketballMonsterSource {
  constructor(private readonly options: BasketballMonsterSourceOptions) {}

  async getDailyProjections(): Promise<DailyProjections> {
    const { text } = await readDailyFile(this.options);
    const players = parseDailyProjections(text);
    return { fetchedAt: new Date(this.options.clock.now()).toISOString(), players };
  }
}
