import { describe, expect, it } from "vitest";
import {
  mayPlay,
  openSlots,
  startersInOrder,
  type LineupPlayer,
  type RosterSlot,
} from "../../../shared/domain";

const slot = (position: string, fits: string[] | null, count = 1): RosterSlot => ({
  position,
  count,
  kind: "starting",
  fits,
});
const ANY = ["PG", "SG", "SF", "PF", "C"];
const SLOTS: RosterSlot[] = [
  slot("PG", ["PG"]),
  slot("G", ["PG", "SG"]),
  slot("C", ["C"]),
  { position: "BN", count: 3, kind: "bench", fits: ANY },
];
const player = (...positions: string[]): LineupPlayer => ({ positions, lockedSlot: null });

describe("openSlots", () => {
  it("counts every starting slot open with nobody playing, and never the bench", () => {
    expect(openSlots(SLOTS, [])).toEqual({
      startingSlots: 3,
      open: 3,
      positions: ["PG", "SG", "C"],
    });
  });

  it("moves placed players around, so a slot is open only when nobody could fill it", () => {
    // The first guard lands in PG and has to stay there: the second only fits G.
    const both = openSlots(SLOTS, [player("PG", "SG"), player("SG")]);
    expect(both).toMatchObject({ open: 1, positions: ["C"] });
    // A lone combo guard takes PG first, and moves to G for a point guard.
    expect(openSlots(SLOTS, [player("PG", "SG")])).toMatchObject({
      open: 2,
      positions: ["PG", "SG", "C"],
    });
  });

  it("gives the same answer whatever order the players come in", () => {
    const players = [player("PG", "SG"), player("PG"), player("C")];
    expect(openSlots(SLOTS, players)).toEqual(openSlots(SLOTS, [...players].reverse()));
  });

  it("leaves out players no slot is left for", () => {
    const guards = [player("PG"), player("PG"), player("PG")];
    expect(openSlots(SLOTS, guards)).toMatchObject({ open: 1, positions: ["C"] });
  });

  it("keeps a locked player in their own slot", () => {
    const locked = { positions: ["PG", "SG"], lockedSlot: "PG" };
    expect(openSlots(SLOTS, [locked, player("PG")])).toMatchObject({ open: 1, positions: ["C"] });
    expect(openSlots(SLOTS, [locked])).toMatchObject({ open: 2, positions: ["PG", "SG", "C"] });
  });

  it("can't tell when the league has a starting slot the app doesn't know", () => {
    expect(openSlots([...SLOTS, slot("X", null)], [])).toBeNull();
  });
});

describe("startersInOrder", () => {
  it("places the first listed first and never unseats them", () => {
    const [combo, point, extra] = [player("PG", "SG"), player("PG"), player("PG")];
    expect(startersInOrder(SLOTS, [combo, point, extra])).toEqual([combo, point]);
  });

  it("keeps a locked player's slot taken, and can't tell with an unknown slot", () => {
    const locked = { positions: [], lockedSlot: "PG" };
    const point = player("PG");
    expect(startersInOrder(SLOTS, [locked, point, player("PG")])).toEqual([point]);
    expect(startersInOrder([slot("X", null)], [point])).toBeNull();
  });
});

describe("mayPlay", () => {
  it.each([null, "GTD", "DTD", "Q", "P"])("counts on a player tagged %s", (tag) => {
    expect(mayPlay(tag)).toBe(true);
  });

  it.each(["O", "INJ", "NA", "SUSP", "OFS"])("doesn't count on a player tagged %s", (tag) => {
    expect(mayPlay(tag)).toBe(false);
  });
});
