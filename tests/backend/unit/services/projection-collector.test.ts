import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { AppError } from "../../../../shared/api/errors";
import {
  describeFile,
  ProjectionCollector,
  type ProjectionCheck,
  type ProjectionFile,
  type RecordedOutcome,
} from "../../../../server/services/projection-collector";
import { fixedClock } from "../../../support/clock";
import { recordingLogger } from "../../../support/logger";

// Made-up rows in the real header's shape; no real projections.
const FILE = "id,last_name,first_name,team\r\n1,Doe,Jane,BOS\r\n2,Roe,Rick,NYK\r\n";

function collectorWith(
  readFile: () => Promise<ProjectionFile>,
  outcome: RecordedOutcome = "saved"
) {
  const recorded: ProjectionCheck[] = [];
  const clock = fixedClock("2026-12-28T15:07:00.000Z");
  const logger = recordingLogger();
  const collector = new ProjectionCollector({
    ownerId: "owner-1",
    readFile: async () => {
      clock.advance(250);
      return readFile();
    },
    recorder: {
      record: async (check) => {
        recorded.push(check);
        return outcome;
      },
    },
    clock,
    logger,
  });
  return { collector, recorded, logger };
}

describe("describeFile", () => {
  it("keeps the header line, counts rows and compresses the exact text", () => {
    const file = describeFile(FILE);
    expect(file.header).toBe("id,last_name,first_name,team");
    expect(file.rowCount).toBe(2);
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(gunzipSync(file.bodyGzip).toString("utf8")).toBe(FILE);
  });

  it("gives the same hash for the same text and a different one when it changes", () => {
    expect(describeFile(FILE).sha256).toBe(describeFile(FILE).sha256);
    expect(describeFile(`${FILE}3,Poe,Pat,LAL\n`).sha256).not.toBe(describeFile(FILE).sha256);
  });

  it("refuses an empty file as a format change", () => {
    expect(() => describeFile("\n\n")).toThrow(
      expect.objectContaining({ code: "PROJECTIONS_FORMAT_CHANGED" })
    );
  });
});

describe("ProjectionCollector", () => {
  it("records a fetched file with its time, duration and size", async () => {
    const { collector, recorded, logger } = collectorWith(async () => ({ text: FILE, bytes: 60 }));
    await expect(collector.check("timer")).resolves.toEqual({
      checkedAt: "2026-12-28T15:07:00.000Z",
      outcome: "saved",
    });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      ownerId: "owner-1",
      source: "basketball-monster-daily",
      startedBy: "timer",
      outcome: "fetched",
      durationMs: 250,
      byteSize: 60,
      file: { rowCount: 2, header: "id,last_name,first_name,team" },
    });
    expect(logger.lines).toEqual([
      expect.objectContaining({
        message: "projections check",
        fields: { outcome: "saved", startedBy: "timer", durationMs: 250 },
      }),
    ]);
  });

  it("passes on what storage did, such as an unchanged file", async () => {
    const { collector } = collectorWith(async () => ({ text: FILE, bytes: 60 }), "unchanged");
    await expect(collector.check("timer")).resolves.toMatchObject({ outcome: "unchanged" });
  });

  it.each([
    ["PROJECTIONS_LINK_REJECTED", "link_rejected"],
    ["PROJECTIONS_UNAVAILABLE", "unavailable"],
    ["PROJECTIONS_FORMAT_CHANGED", "format_rejected"],
  ] as const)("records a %s fetch as %s with no file", async (code, outcome) => {
    const { collector, recorded } = collectorWith(async () => {
      throw new AppError(code, "failed");
    }, outcome);
    await expect(collector.check("timer")).resolves.toMatchObject({ outcome });
    expect(recorded[0]).toMatchObject({ outcome, byteSize: null, file: null });
  });

  it("throws anything else, so the job fails instead of recording a false gap", async () => {
    const { collector, recorded } = collectorWith(async () => {
      throw new Error("bug");
    });
    await expect(collector.check("timer")).rejects.toThrow("bug");
    expect(recorded).toHaveLength(0);
  });
});
