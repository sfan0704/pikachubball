import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AppError } from "../../../../../shared/api/errors";
import { parseDailyProjections } from "../../../../../server/fantasy/basketball-monster/daily-projections-parser";

const CSV = readFileSync("tests/backend/fixtures/basketball-monster/daily-projections.csv", "utf8");
const [HEADER = ""] = CSV.split("\n");

function failure(text: string): AppError {
  try {
    parseDailyProjections(text);
  } catch (error) {
    return error as AppError;
  }
  throw new Error("parsed");
}

describe("parseDailyProjections", () => {
  it("reads every row of the recorded header's file into Yahoo stat ids", () => {
    const players = parseDailyProjections(CSV);
    expect(players).toHaveLength(13);
    expect(players[0]).toEqual({
      bbmId: "9001",
      name: "Dennis Schroder",
      nbaTeam: "CHA",
      positions: ["PG"],
      opponent: "@BOS",
      minutes: 28.5,
      injury: null,
      stats: {
        "2": 28.5,
        "3": 11.5,
        "4": 5.2,
        "6": 2.8,
        "7": 2.4,
        "10": 1.8,
        "12": 14.2,
        "15": 2.9,
        "16": 5.6,
        "17": 0.9,
        "18": 0.1,
        "19": 2.1,
        "27": 0.08,
        "28": 0,
      },
    });
    expect(players[1]?.positions).toEqual(["SG", "SF"]);
    expect(players[5]).toMatchObject({ minutes: 0, injury: "Out" });
  });

  it("reads columns in any order and spells teams as Yahoo does", () => {
    const columns = HEADER.split(",");
    const row = columns.map((column) =>
      column === "team"
        ? "PHO"
        : ["full_name", "position", "opponent", "id"].includes(column)
          ? "X"
          : "1"
    );
    const reversed = [columns.reverse().join(","), row.reverse().join(",")].join("\n");
    expect(parseDailyProjections(reversed)[0]).toMatchObject({ nbaTeam: "PHX", injury: "1" });
  });

  it.each(["free throws", "field_goals_missed", "full_name", "team"])(
    "names a missing %s column",
    (column) => {
      const columns = HEADER.split(",").filter((name) => name !== column);
      const error = failure(`${columns.join(",")}\n`);
      expect(error.code).toBe("PROJECTIONS_FORMAT_CHANGED");
      expect(error.details).toEqual({ column });
      expect(error.message).toContain(column);
    }
  );

  it("refuses a blank or non-numeric stat instead of reading 0", () => {
    const row = CSV.split("\n")[1]?.replace(",14.2,", ",,") ?? "";
    const error = failure(`${HEADER}\n${row}`);
    expect(error).toMatchObject({
      code: "PROJECTIONS_FORMAT_CHANGED",
      details: { column: "points" },
    });
  });

  it("refuses a row of the wrong width, an empty file and broken quoting", () => {
    expect(failure(`${HEADER}\n1,2,3`).code).toBe("PROJECTIONS_FORMAT_CHANGED");
    expect(failure("").message).toContain("empty");
    expect(failure(`${HEADER}\n"open`).message).toContain("readable CSV");
  });

  it("refuses a row with an empty name", () => {
    const row = CSV.split("\n")[1]?.replace("Dennis Schroder,22.1", ",22.1") ?? "";
    expect(failure(`${HEADER}\n${row}`).details).toEqual({ column: "full_name" });
  });
});
