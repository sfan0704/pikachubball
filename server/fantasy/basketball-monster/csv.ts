/** Why a CSV text can't be read as rows: an opening quote with no closing one. */
export class CsvSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CsvSyntaxError";
  }
}

/** One field read from the text, where reading goes on, and whether the field ended its row. */
interface ReadField {
  readonly value: string;
  readonly next: number;
  readonly endsRow: boolean;
}

/** Reads a quoted field starting after its opening quote, up to its closing quote. */
function quotedValue(text: string, start: number): { value: string; next: number } {
  let value = "";
  let index = start;
  while (index < text.length) {
    if (text[index] !== '"') {
      value += text[index];
      index += 1;
    } else if (text[index + 1] === '"') {
      value += '"';
      index += 2;
    } else {
      return { value, next: index + 1 };
    }
  }
  throw new CsvSyntaxError("A quoted field is never closed");
}

/** Reads one field from `start` and the separator after it (comma, line break or the end). */
function readField(text: string, start: number): ReadField {
  let value = "";
  let index = start;
  if (text[index] === '"') {
    ({ value, next: index } = quotedValue(text, index + 1));
  }
  while (index < text.length && !",\r\n".includes(text[index] ?? "")) {
    value += text[index];
    index += 1;
  }
  if (text[index] === ",") {
    return { value, next: index + 1, endsRow: false };
  }
  const lineBreak = text[index] === "\r" && text[index + 1] === "\n" ? 2 : 1;
  return { value, next: index + lineBreak, endsRow: true };
}

/**
 * Rows of a CSV text (RFC 4180): fields split by commas, quoted fields may hold
 * commas, quotes ("") and line breaks, lines end in LF or CRLF. Blank lines
 * are left out. A byte-order mark at the start is ignored.
 */
export function parseCsv(input: string): string[][] {
  const text = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let index = 0;
  while (index < text.length) {
    const field = readField(text, index);
    row.push(field.value);
    index = field.next;
    if (field.endsRow) {
      if (row.length > 1 || row[0] !== "") {
        rows.push(row);
      }
      row = [];
    }
  }
  return rows;
}
