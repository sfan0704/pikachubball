import { describe, expect, it } from "vitest";
import { CsvSyntaxError, parseCsv } from "../../../../../server/fantasy/basketball-monster/csv";

describe("parseCsv", () => {
  it("splits rows and fields, with LF or CRLF line ends", () => {
    expect(parseCsv("a,b\r\n1,2\n3,4")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("reads quoted fields with commas, doubled quotes and line breaks", () => {
    expect(parseCsv('name,note\n"Jokic, Nikola","says ""hi""\nthen"\n')).toEqual([
      ["name", "note"],
      ["Jokic, Nikola", 'says "hi"\nthen'],
    ]);
  });

  it("keeps empty fields, skips blank lines and a byte-order mark", () => {
    expect(parseCsv("\uFEFFa,b,c\n\n1,,3\n,,\n")).toEqual([
      ["a", "b", "c"],
      ["1", "", "3"],
      ["", "", ""],
    ]);
  });

  it("refuses a quote that never closes", () => {
    expect(() => parseCsv('a\n"open')).toThrow(CsvSyntaxError);
  });

  it("reads nothing from an empty text", () => {
    expect(parseCsv("")).toEqual([]);
  });
});
