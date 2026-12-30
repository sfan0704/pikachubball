import { describe, expect, it } from "vitest";
import { lastFinishedDay, type DatedGame, type GameState } from "../../../shared/domain";

const tipOff = (date: string) => `${date}T23:30:00.000Z`;
const final = (date: string): DatedGame => ({
  date,
  state: { kind: "final", tipOff: tipOff(date), result: "W", ownScore: 110, opponentScore: 100 },
});
const live = (date: string): DatedGame => ({
  date,
  state: { kind: "live", tipOff: tipOff(date), progress: { kind: "text", text: "Halftime" } },
});
const scheduled = (date: string): DatedGame => ({
  date,
  state: { kind: "scheduled", tipOff: tipOff(date) } satisfies GameState,
});
const at = (iso: string) => Date.parse(iso);

describe("lastFinishedDay", () => {
  it("is the latest date whose games are all final, whatever order they come in", () => {
    const games = [final("2026-12-29"), final("2026-12-27"), scheduled("2026-12-30")];
    expect(lastFinishedDay(games, at("2026-12-30T15:00:00Z"))).toBe("2026-12-29");
  });

  it("skips a day with a game still live, even after midnight", () => {
    const games = [final("2026-12-28"), final("2026-12-29"), live("2026-12-29")];
    expect(lastFinishedDay(games, at("2026-12-30T05:30:00Z"))).toBe("2026-12-28");
  });

  it("skips a day with a game still to tip off or not yet flagged live", () => {
    const games = [final("2026-12-28"), final("2026-12-29"), scheduled("2026-12-29")];
    expect(lastFinishedDay(games, at("2026-12-29T20:00:00Z"))).toBe("2026-12-28");
    expect(lastFinishedDay(games, at("2026-12-29T23:45:00Z"))).toBe("2026-12-28");
  });

  it("isn't held back by a postponed game, whose tip-off is long past", () => {
    const games = [final("2026-12-28"), final("2026-12-29"), scheduled("2026-12-29")];
    expect(lastFinishedDay(games, at("2026-12-30T15:00:00Z"))).toBe("2026-12-29");
  });

  it("is null with no finished game", () => {
    expect(lastFinishedDay([], at("2026-12-30T15:00:00Z"))).toBeNull();
    expect(lastFinishedDay([scheduled("2026-12-30")], at("2026-12-30T15:00:00Z"))).toBeNull();
  });
});
