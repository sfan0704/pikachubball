import { z } from "zod";
import { AppError } from "../../../shared/api/errors";
import { normalizeNbaTeam } from "../../../shared/domain";
import type { DailyProjection } from "./basketball-monster-source";
import { CsvSyntaxError, parseCsv } from "./csv";

/** Columns of the daily file that projections are read from, and the Yahoo stat each is. */
const STAT_COLUMNS: Readonly<Record<string, string>> = {
  minutes: "2",
  "field goals": "4",
  "free throws": "7",
  threes: "10",
  points: "12",
  rebounds: "15",
  assists: "16",
  steals: "17",
  blocks: "18",
  turnovers: "19",
  "double doubles": "27",
  "triple doubles": "28",
};

/** Missed shots: Yahoo counts attempts, which are makes plus misses. */
const ATTEMPTS: readonly { made: string; missed: string; statId: string }[] = [
  { made: "field goals", missed: "field_goals_missed", statId: "3" },
  { made: "free throws", missed: "free_throws_missed", statId: "6" },
];

/** Every column the parser reads; the file's other columns (value, usage, twos…) are ignored. */
const REQUIRED_COLUMNS: readonly string[] = [
  "id",
  "full_name",
  "team",
  "position",
  "opponent",
  "injury",
  ...Object.keys(STAT_COLUMNS),
  ...ATTEMPTS.map(({ missed }) => missed),
];

const NUMBER = /^-?\d+(\.\d+)?$/;

const textSchema = z.string().trim().min(1);

/** The file no longer looks as recorded; names the column when one is to blame. */
function formatChanged(problem: string, column?: string): AppError {
  return new AppError(
    "PROJECTIONS_FORMAT_CHANGED",
    `Basketball Monster's file changed: ${problem}`,
    column === undefined ? undefined : { column }
  );
}

function numberIn(cells: Readonly<Record<string, string>>, column: string): number {
  const cell = (cells[column] ?? "").trim();
  if (!NUMBER.test(cell)) {
    throw formatChanged(`column "${column}" has a value that isn't a number`, column);
  }
  return Number(cell);
}

function textIn(cells: Readonly<Record<string, string>>, column: string): string {
  const parsed = textSchema.safeParse(cells[column]);
  if (!parsed.success) {
    throw formatChanged(`column "${column}" is empty on a row`, column);
  }
  return parsed.data;
}

function projectionOf(cells: Readonly<Record<string, string>>): DailyProjection {
  const stats: Record<string, number> = {};
  for (const [column, statId] of Object.entries(STAT_COLUMNS)) {
    stats[statId] = numberIn(cells, column);
  }
  for (const { made, missed, statId } of ATTEMPTS) {
    stats[statId] = numberIn(cells, made) + numberIn(cells, missed);
  }
  const injury = (cells.injury ?? "").trim();
  return {
    bbmId: textIn(cells, "id"),
    name: textIn(cells, "full_name"),
    nbaTeam: normalizeNbaTeam(textIn(cells, "team")),
    positions: textIn(cells, "position")
      .split("/")
      .map((position) => position.trim())
      .filter((position) => position.length > 0),
    opponent: textIn(cells, "opponent"),
    minutes: stats["2"] ?? 0,
    injury: injury === "" ? null : injury,
    stats,
  };
}

function rowsOf(text: string): string[][] {
  try {
    return parseCsv(text);
  } catch (error) {
    if (error instanceof CsvSyntaxError) {
      throw formatChanged("it isn't a readable CSV file");
    }
    throw error;
  }
}

/**
 * Basketball Monster's daily projections CSV as projections. The header must
 * name every column read (in any order); a missing column, a row of the wrong
 * width or a value that isn't a number is PROJECTIONS_FORMAT_CHANGED naming the
 * column, so a changed file is never read as zeros.
 */
export function parseDailyProjections(text: string): DailyProjection[] {
  const [header, ...rows] = rowsOf(text);
  if (header === undefined) {
    throw formatChanged("it is empty");
  }
  const columns = header.map((column) => column.trim());
  const absent = REQUIRED_COLUMNS.find((column) => !columns.includes(column));
  if (absent !== undefined) {
    throw formatChanged(`column "${absent}" is missing`, absent);
  }
  return rows.map((row) => {
    if (row.length !== columns.length) {
      throw formatChanged(`a row has ${row.length} columns, not ${columns.length}`);
    }
    return projectionOf(Object.fromEntries(columns.map((column, index) => [column, row[index]])));
  });
}
