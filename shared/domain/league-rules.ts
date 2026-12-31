import type { LeagueCategory } from "./team-table";

/** What a roster slot is for: it counts for the team, sits on the bench, or holds an injured or not-active player. */
export type RosterSlotKind = "starting" | "bench" | "injured" | "not-active";

/** One kind of roster slot, in the league's own order. */
export interface RosterSlot {
  /** Yahoo's slot name, for example "PG", "G", "Util", "BN" or "IL". */
  readonly position: string;
  readonly count: number;
  /** Null when Yahoo marks the slot non-starting and the app doesn't know the slot. */
  readonly kind: RosterSlotKind | null;
  /** The player positions (PG, SG, SF, PF, C) that can fill it; null when the app doesn't know the slot. */
  readonly fits: readonly string[] | null;
}

/** How many players a team can hold outside its injured and not-active slots; null when the league has a slot the app doesn't know. */
export function rosterLimit(slots: readonly RosterSlot[]): number | null {
  if (slots.some(({ kind }) => kind === null)) {
    return null;
  }
  return slots
    .filter(({ kind }) => kind === "starting" || kind === "bench")
    .reduce((sum, { count }) => sum + count, 0);
}

/** How the league's waivers work, as Yahoo's settings say. */
export interface WaiverRules {
  /** Yahoo's waiver type code, for example "R" or "FR"; null when Yahoo sent none. */
  readonly type: string | null;
  /** How many days a dropped player stays on waivers; null when Yahoo sent none. */
  readonly days: number | null;
  /** Whether the league uses a free-agent budget (FAAB); null when Yahoo sent none. */
  readonly usesFaab: boolean | null;
}

/** How an accepted trade is reviewed before it goes through, as Yahoo's settings say. */
export interface TradeReview {
  /** A league vote, the commissioner or nobody; null when Yahoo sent no setting the app knows. */
  readonly by: "vote" | "commissioner" | "none" | null;
  /** Days the review lasts; null when Yahoo sent none. */
  readonly days: number | null;
}

/** One team's moves: adds this scoring week and this season, trades, waiver priority and budget left. */
export interface TeamMoves {
  readonly teamKey: string;
  readonly teamName: string;
  /** Adds in the scoring week Yahoo counts them for; null when Yahoo didn't send a weekly count. */
  readonly addsThisWeek: { readonly week: number; readonly used: number } | null;
  readonly addsThisSeason: number | null;
  readonly tradesThisSeason: number | null;
  readonly waiverPriority: number | null;
  /** FAAB left; null in a league without FAAB or when Yahoo sent none. */
  readonly faabLeft: number | null;
}

/** A league's rules and every team's moves. Keeper rules are not here: they stay with the user's agent. */
export interface LeagueRules {
  readonly leagueKey: string;
  readonly categories: readonly LeagueCategory[];
  readonly rosterSlots: readonly RosterSlot[];
  readonly seasonAddCap: number | null;
  readonly weeklyAddCap: number | null;
  readonly waivers: WaiverRules;
  /**
   * Whether a player added today counts today, as long as their game hasn't
   * begun. Null when Yahoo's settings don't show it; never a measured no.
   */
  readonly addsCountSameDay: true | null;
  /** The last day trades are allowed (YYYY-MM-DD); null when Yahoo sent none. */
  readonly tradeDeadline: string | null;
  readonly tradeReview: TradeReview;
  readonly playoffStartWeek: number | null;
  readonly playoffTeams: number | null;
  readonly draftType: "auction" | "snake" | null;
  readonly teams: readonly TeamMoves[];
  readonly fetchedAt: string;
}

/** Adds used against a cap; cap and left are null when the league's cap is unknown. */
export interface CapUsage {
  readonly used: number;
  readonly cap: number | null;
  readonly left: number | null;
}

/** A team's adds this scoring week and this season; null where Yahoo sent no count. */
export interface AddUsage {
  readonly thisWeek: (CapUsage & { readonly week: number }) | null;
  readonly thisSeason: CapUsage | null;
}

function usage(used: number, cap: number | null): CapUsage {
  return { used, cap, left: cap === null ? null : Math.max(cap - used, 0) };
}

/** How many adds a team has used and has left, this scoring week and this season. */
export function addUsage(
  team: Pick<TeamMoves, "addsThisWeek" | "addsThisSeason">,
  caps: Pick<LeagueRules, "weeklyAddCap" | "seasonAddCap">
): AddUsage {
  const { addsThisWeek: week, addsThisSeason: season } = team;
  return {
    thisWeek: week === null ? null : { week: week.week, ...usage(week.used, caps.weeklyAddCap) },
    thisSeason: season === null ? null : usage(season, caps.seasonAddCap),
  };
}
