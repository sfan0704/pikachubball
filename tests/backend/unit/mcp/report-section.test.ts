import { describe, expect, it } from "vitest";
import {
  dataFingerprint,
  findingFact,
  rounded,
  yahooFact,
} from "../../../../server/mcp/report-section";

describe("report facts", () => {
  it("gives Yahoo's numbers an id, a source and a status", () => {
    expect(yahooFact("466.p.1.line", { minutes: 30 })).toEqual({
      id: "466.p.1.line",
      source: "Yahoo Fantasy",
      status: "verified",
      minutes: 30,
    });
  });

  it("marks a finding that couldn't be checked, whatever it is built on", () => {
    const status = (result: "yes" | "no" | "not-checked", measured?: "estimate") =>
      findingFact("x", { result, numbers: {} }, measured).status;

    expect(status("yes")).toBe("verified");
    expect(status("no")).toBe("verified");
    expect(status("not-checked")).toBe("not-checked");
    expect(status("no", "estimate")).toBe("estimate");
    expect(status("not-checked", "estimate")).toBe("not-checked");
  });
});

describe("dataFingerprint", () => {
  it("is the same for equal data in any key order, and changes with any value", () => {
    const print = dataFingerprint({ a: 1, b: [{ c: 2, d: null }] });

    expect(print).toMatch(/^[0-9a-f]{16}$/);
    expect(dataFingerprint({ b: [{ d: null, c: 2 }], a: 1 })).toBe(print);
    expect(dataFingerprint({ a: 1, b: [{ c: 3, d: null }] })).not.toBe(print);
  });
});

describe("rounded", () => {
  it("keeps 3 decimals at any depth and leaves everything else alone", () => {
    expect(rounded({ a: [1 / 3, 20], b: { c: null, d: "0.12345", e: true } })).toEqual({
      a: [0.333, 20],
      b: { c: null, d: "0.12345", e: true },
    });
  });
});
