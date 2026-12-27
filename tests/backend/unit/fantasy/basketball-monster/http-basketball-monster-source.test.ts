import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  FETCH_TIME_LIMIT_MS,
  HttpBasketballMonsterSource,
  MAX_FILE_BYTES,
} from "../../../../../server/fantasy/basketball-monster/http-basketball-monster-source";
import { silentLogger } from "../../../../support/dependencies";
import { fixedClock } from "../../../../support/clock";

const { ReadableStream } = globalThis;
const CSV = readFileSync("tests/backend/fixtures/basketball-monster/daily-projections.csv", "utf8");
const LINK = new URL("https://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-key");

function sourceWith(fetch: typeof globalThis.fetch) {
  return new HttpBasketballMonsterSource({
    link: LINK,
    fetch,
    logger: silentLogger,
    clock: fixedClock("2026-11-11T20:00:00.000Z"),
  });
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as { code: string }).code;
  }
  return "OK";
}

describe("HttpBasketballMonsterSource", () => {
  it("reads the file once, follows no redirect and has a time limit", async () => {
    const fetch = vi.fn(async () => new Response(CSV, { headers: { "content-type": "text/csv" } }));
    const daily = await sourceWith(fetch).getDailyProjections();

    expect(daily).toMatchObject({ fetchedAt: "2026-11-11T20:00:00.000Z" });
    expect(daily.players).toHaveLength(13);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url).toBe(LINK);
    expect(init.redirect).toBe("manual");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(FETCH_TIME_LIMIT_MS).toBe(10_000);
  });

  it.each([
    [
      "a network failure or the time limit",
      () => Promise.reject(Object.assign(new Error("t"), { name: "TimeoutError" })),
      "PROJECTIONS_UNAVAILABLE",
    ],
    ["a refusal", async () => new Response("", { status: 403 }), "PROJECTIONS_LINK_REJECTED"],
    ["a server error", async () => new Response("", { status: 500 }), "PROJECTIONS_UNAVAILABLE"],
  ])("turns %s into its code", async (_, answer, code) => {
    expect(await codeOf(sourceWith(vi.fn(answer)).getDailyProjections())).toBe(code);
  });

  it("stops reading past 5 MB", async () => {
    const big = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(big);
        if (sent > 10) {
          controller.close();
        }
      },
    });
    const code = await codeOf(sourceWith(async () => new Response(body)).getDailyProjections());
    expect(code).toBe("PROJECTIONS_FORMAT_CHANGED");
    expect(sent).toBeLessThanOrEqual(MAX_FILE_BYTES / big.byteLength + 2);
  });

  it("reads an empty body as a changed file", async () => {
    const code = await codeOf(sourceWith(async () => new Response(null)).getDailyProjections());
    expect(code).toBe("PROJECTIONS_FORMAT_CHANGED");
  });

  it("treats a body that breaks off as unavailable", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("reset"));
      },
    });
    const code = await codeOf(sourceWith(async () => new Response(body)).getDailyProjections());
    expect(code).toBe("PROJECTIONS_UNAVAILABLE");
  });
});
