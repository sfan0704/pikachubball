import type { RosterSlotKind } from "../../../shared/domain";

const ANY = ["PG", "SG", "SF", "PF", "C"] as const;

/*
 * Yahoo's settings list each slot's name and whether it starts, but not which
 * player positions fit it, so Yahoo's NBA slots are spelled out here. A slot
 * not listed is unknown to the app and says so.
 */
const FITS: Readonly<Record<string, readonly string[]>> = {
  PG: ["PG"],
  SG: ["SG"],
  G: ["PG", "SG"],
  SF: ["SF"],
  PF: ["PF"],
  F: ["SF", "PF"],
  C: ["C"],
  FC: ["SF", "PF", "C"],
  Util: ANY,
  BN: ANY,
  IL: ANY,
  "IL+": ANY,
  NA: ANY,
};

const NON_STARTING: Readonly<Record<string, RosterSlotKind>> = {
  BN: "bench",
  IL: "injured",
  "IL+": "injured",
  NA: "not-active",
};

/** The player positions that can fill a Yahoo NBA slot; null for a slot the app doesn't know. */
export function nbaSlotFits(position: string): readonly string[] | null {
  return FITS[position] ?? null;
}

/** What a slot is for: Yahoo's starting flag decides, and a known reserve slot says which kind. */
export function nbaSlotKind(position: string, isStarting: boolean): RosterSlotKind | null {
  return isStarting ? "starting" : (NON_STARTING[position] ?? null);
}
