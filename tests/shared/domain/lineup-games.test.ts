import { describe, expect, it } from "vitest";
import {
  gamesThatFit,
  type LineupWeek,
  type RosterSlot,
  type LineupGamesPlayer,
} from "../../../shared/domain";

const [MON, TUE, WED] = ["2026-11-09", "2026-11-10", "2026-11-11"];

const guardSlot: RosterSlot = { position: "G", count: 1, kind: "starting", fits: ["PG", "SG"] };
const SLOTS: RosterSlot[] = [
  guardSlot,
  { position: "BN", count: 2, kind: "bench", fits: ["PG", "SG", "C"] },
];
const WEEK: LineupWeek = { dates: [MON, TUE, WED], rosterSlots: SLOTS, locks: [] };

/** A guard whose one game adds `oneGame`. */
const guard = (playerKey: string, oneGame: number | null, dates: string[]): LineupGamesPlayer => ({
  playerKey,
  positions: ["PG"],
  oneGame,
  dates,
});

describe("gamesThatFit", () => {
  it("starts the best player each day and benches the rest", () => {
    const fitting = gamesThatFit(WEEK, [guard("weak", 1, [MON, TUE]), guard("good", 2, [TUE])]);
    expect(Object.fromEntries(fitting ?? [])).toEqual({ weak: [MON], good: [TUE] });
  });

  it("puts a player with an unknown score behind a known one", () => {
    const fitting = gamesThatFit(WEEK, [guard("a", null, [MON]), guard("b", -5, [MON])]);
    expect(fitting?.get("b")).toEqual([MON]);
    expect(fitting?.get("a")).toEqual([]);
  });

  it("leaves out a slot whose player's game has begun, on that date only", () => {
    const locked = { ...WEEK, locks: [{ date: MON, slot: "G" }] };
    expect(gamesThatFit(locked, [guard("a", 1, [MON, TUE])])?.get("a")).toEqual([TUE]);
  });

  it("can't tell with a starting slot the app doesn't know", () => {
    const rosterSlots = [{ ...guardSlot, fits: null }];
    expect(gamesThatFit({ ...WEEK, rosterSlots }, [])).toBeNull();
  });
});
