/**
 * The daily report's drop order (FAN-235): the user's own players from weakest
 * to strongest, by one fixed rule. It is evidence for a drop, never the
 * decision, and it knows nothing about keeper prices or this week's games.
 */
import { competitionRanks } from "./fantasy-rules";
import { REPORT_CUTOFFS } from "./report-cutoffs";

/** One of the user's players with the two scores the order uses (`playerScore`, higher is better). */
export interface DropCandidate {
  readonly playerKey: string;
  readonly seasonScore: number | null;
  readonly last14Score: number | null;
  /** Null when the player's last 14 days weren't read, which is different from no games. */
  readonly last14Games: number | null;
}

/** A player's place; tied players share a rank and are listed by player key. */
export interface RankedDrop {
  readonly playerKey: string;
  /** 1 is the weakest. */
  readonly rank: number;
  readonly strength: number;
  /** Season alone when the player has too few games in the last 14 days to judge form by. */
  readonly basis: "season-and-last14" | "season";
}

/** Why a player has no place in the order. */
export type DropReason = "season-score-unknown" | "last14-unknown";

/** The order, weakest first, and the players it can't place. */
export interface DropOrder {
  readonly ranked: readonly RankedDrop[];
  readonly unranked: readonly { readonly playerKey: string; readonly reason: DropReason }[];
}

function strengthOf({ seasonScore, last14Score, last14Games }: DropCandidate) {
  if (seasonScore === null) {
    return "season-score-unknown";
  }
  if (last14Games === null) {
    return "last14-unknown";
  }
  if (last14Games < REPORT_CUTOFFS.recentMinGames) {
    return { strength: seasonScore, basis: "season" } as const;
  }
  return last14Score === null
    ? "last14-unknown"
    : ({ strength: (seasonScore + last14Score) / 2, basis: "season-and-last14" } as const);
}

/**
 * Ranks the players weakest first by the mean of their season and last-14-day
 * scores. With fewer than 4 games in the last 14 days, the season score stands
 * alone. A player with a missing score is named, not placed.
 */
export function rankDrops(players: readonly DropCandidate[]): DropOrder {
  const ordered = [...players].sort((a, b) => (a.playerKey < b.playerKey ? -1 : 1));
  const placed = ordered.flatMap((player) => {
    const strength = strengthOf(player);
    return typeof strength === "string" ? [] : [{ playerKey: player.playerKey, ...strength }];
  });
  const rows = placed.sort((a, b) => a.strength - b.strength);
  const ranks = competitionRanks(
    rows.map(({ strength }) => strength),
    "lower"
  );
  return {
    ranked: rows.map((row, index) => ({ ...row, rank: ranks[index] as number })),
    unranked: ordered.flatMap((player) => {
      const reason = strengthOf(player);
      return typeof reason === "string" ? [{ playerKey: player.playerKey, reason }] : [];
    }),
  };
}
