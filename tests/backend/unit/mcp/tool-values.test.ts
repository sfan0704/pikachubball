import { describe, expect, it } from "vitest";
import {
  categoryValues,
  entryValue,
  gameOut,
  knownValue,
  withSource,
} from "../../../../server/mcp/tool-values";

describe("tool values", () => {
  it("never turns a missing value into 0", () => {
    expect(knownValue(null)).toEqual({ value: null, reason: "unavailable" });
    expect(knownValue(0)).toEqual({ value: 0 });
    expect(entryValue({ kind: "didNotPlay" })).toEqual({ value: null, reason: "did-not-play" });
    expect(entryValue({ kind: "noGame" })).toEqual({ value: null, reason: "no-game" });
    expect(
      categoryValues({ "12": 4 }, [
        { statId: "12", displayName: "PTS", direction: "higher", makeup: { kind: "counting" } },
        { statId: "5", displayName: "FG%", direction: "higher", makeup: { kind: "unavailable" } },
      ])
    ).toEqual({ "12": { value: 4 }, "5": { value: null, reason: "unavailable" } });
  });

  it("gives a ratio's parts, also when there were no attempts", () => {
    expect(entryValue({ kind: "value", value: 0.5, parts: { top: 3, bottom: 6 } })).toEqual({
      value: 0.5,
      numerator: 3,
      denominator: 6,
    });
    expect(entryValue({ kind: "value", value: null, parts: { top: 0, bottom: 0 } })).toEqual({
      value: null,
      reason: "unavailable",
      numerator: 0,
      denominator: 0,
    });
  });

  it("tells a game's state from the player's side", () => {
    const tipOff = "2026-11-12T00:00:00.000Z";
    expect(gameOut({ kind: "noGame" })).toBeNull();
    expect(gameOut(undefined)).toBeNull();
    expect(
      gameOut({
        kind: "live",
        tipOff,
        progress: { kind: "clock", period: 3, clock: "7:48", ownScore: 70, opponentScore: 66 },
      })
    ).toEqual({ state: "live", tipOff, progress: { period: 3, clock: "7:48", score: "70-66" } });
    expect(gameOut({ kind: "live", tipOff, progress: { kind: "text", text: "Halftime" } })).toEqual(
      {
        state: "live",
        tipOff,
        progress: { text: "Halftime" },
      }
    );
    expect(
      gameOut({ kind: "final", tipOff, result: "L", ownScore: 101, opponentScore: 110 })
    ).toEqual({ state: "final", tipOff, result: "L", score: "101-110" });
  });

  it("stamps the oldest fetch time, and needs one", () => {
    expect(withSource(["2026-11-11T20:00:00.000Z", "2026-11-11T19:58:00.000Z"], { a: 1 })).toEqual({
      source: "Yahoo Fantasy",
      fetchedAt: "2026-11-11T19:58:00.000Z",
      a: 1,
    });
    expect(() => withSource([], {})).toThrow();
  });
});
