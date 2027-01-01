import {
  lineOf,
  measured,
  type PeriodTotals,
  type RosterSlot,
  type ScoringPool,
  type SnapshotPlayer,
  type StatTotals,
  type WeekSnapshot,
} from "../../shared/domain";
import { STANDARD_CATEGORIES, STAT, type StatName } from "./builders";

/** Made-up stats by readable name. */
type Stats = Partial<Record<StatName, number>>;

/** Stats by stat id, every one the standard categories need, 0 unless given. */
export function totalsOf(stats: Stats): StatTotals {
  const names = [
    "fga",
    "fgm",
    "fta",
    "ftm",
    "tpm",
    "pts",
    "reb",
    "ast",
    "stl",
    "blk",
    "to",
  ] as const;
  const all: Stats = { ...Object.fromEntries(names.map((name) => [name, 0])), ...stats };
  return Object.fromEntries(
    Object.entries(all).map(([name, value]) => [STAT[name as StatName], value])
  );
}

/** A season at these averages over the given games. */
export function seasonOf(perGame: Stats, gamesPlayed: number): PeriodTotals {
  const stats = Object.entries(totalsOf(perGame)).map(
    ([statId, value]) => [statId, measured((value ?? 0) * gamesPlayed)] as const
  );
  return { gamesPlayed, line: lineOf(Object.fromEntries(stats)) };
}

/** Three made-up players' averages. */
export const AVERAGES = {
  guard: {
    ...{ tpm: 2, pts: 18, reb: 4, ast: 7, stl: 1.5, blk: 0.2, to: 3 },
    ...{ fgm: 6.5, fga: 14, ftm: 3, fta: 4 },
  },
  big: {
    ...{ tpm: 0, pts: 14, reb: 11, ast: 2, stl: 0.5, blk: 2, to: 1.5 },
    ...{ fgm: 6, fga: 10, ftm: 2, fta: 4 },
  },
  wing: {
    ...{ tpm: 3, pts: 16, reb: 6, ast: 3, stl: 1, blk: 0.5, to: 2 },
    ...{ fgm: 5.5, fga: 13, ftm: 2, fta: 2.5 },
  },
} satisfies Record<string, Stats>;

/** The player spreads measured on a real league, by stat id; percentages in makes. */
const SPREADS: Readonly<Record<string, number>> = {
  ...{ "10": 0.982, "12": 6.162, "15": 2.372, "16": 2.004, "17": 0.395 },
  ...{ "18": 0.496, "19": 0.832, "5": 0.69, "8": 0.336 },
};

/** The standard nine categories with those spreads. */
export const POOL: ScoringPool = {
  categories: STANDARD_CATEGORIES,
  scales: Object.fromEntries(
    Object.entries(SPREADS).map(([statId, spread]) => [
      statId,
      { rosteredRatio: { "5": 0.47, "8": 0.78 }[statId] ?? null, mean: 0, spread },
    ])
  ),
};

export const DAYS = ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];

/** Two slots any player fits, and a bench. */
export const TWO_SLOTS: readonly RosterSlot[] = [
  { position: "Util", count: 2, kind: "starting", fits: ["G", "C"] },
  { position: "BN", count: 3, kind: "bench", fits: ["G", "C"] },
];

/** A healthy guard with a 30-game season and no games left, unless told otherwise. */
export function snapshotPlayer(overrides: Partial<SnapshotPlayer> = {}): SnapshotPlayer {
  return {
    playerKey: "p1",
    positions: ["G"],
    designation: null,
    season: seasonOf(AVERAGES.guard, 30),
    dates: [],
    startedToday: null,
    ...overrides,
  };
}

/** A game at the given share played, in Yahoo's quarter and clock. */
export const clock = (period: number, time: string) =>
  ({ kind: "clock", period, clock: time, ownScore: 0, opponentScore: 0 }) as const;

/** A close week: a guard and a big against a wing and a big whose live game is at halftime. */
export function buildSnapshot(overrides: Partial<WeekSnapshot> = {}): WeekSnapshot {
  return {
    dates: DAYS,
    rosterSlots: TWO_SLOTS,
    pool: POOL,
    punts: new Set(),
    mine: {
      counted: totalsOf({
        ...{ tpm: 20, pts: 200, reb: 80, ast: 45, stl: 14, blk: 10, to: 25 },
        ...{ fgm: 75, fga: 160, ftm: 30, fta: 40 },
      }),
      players: [
        snapshotPlayer({ playerKey: "guard", dates: DAYS.slice(1) }),
        snapshotPlayer({
          playerKey: "big",
          season: seasonOf(AVERAGES.big, 12),
          dates: DAYS.slice(1, 2),
        }),
      ],
    },
    theirs: {
      counted: totalsOf({
        ...{ tpm: 24, pts: 205, reb: 75, ast: 48, stl: 12, blk: 6, to: 27 },
        ...{ fgm: 76, fga: 165, ftm: 29, fta: 35 },
      }),
      players: [
        snapshotPlayer({
          playerKey: "wing",
          season: seasonOf(AVERAGES.wing, 28),
          dates: DAYS.slice(1, 3),
        }),
        snapshotPlayer({
          playerKey: "live-big",
          season: seasonOf(AVERAGES.big, 20),
          startedToday: { slot: "Util", live: { kind: "text", text: "Halftime" } },
        }),
      ],
    },
    ...overrides,
  };
}
