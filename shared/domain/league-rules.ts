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
  /** Adds in the scoring week Yahoo counts them for; null when Yahoo didn't send a weekly count the app can read. */
  readonly addsThisWeek: { readonly week: number; readonly used: number } | null;
  /** Null when Yahoo didn't send a count the app can read. */
  readonly addsThisSeason: number | null;
  readonly tradesThisSeason: number | null;
  readonly waiverPriority: number | null;
  /** FAAB left; null in a league without FAAB or when Yahoo sent none. */
  readonly faabLeft: number | null;
}

/** A limit Yahoo's answer doesn't settle: the setting was left out, or its value wasn't a whole number of adds. */
export interface UnreadableLimit {
  readonly kind: "unreadable";
  readonly reason: "missing" | "malformed";
}

/** A cap on adds. A cap of 0 is a limit, no limit is its own kind, and an unreadable cap is neither. */
export type AddLimit =
  | { readonly kind: "limited"; readonly cap: number }
  | { readonly kind: "unlimited" }
  | UnreadableLimit;

/** A league's rules and every team's moves. Keeper rules are not here: they stay with the user's agent. */
export interface LeagueRules {
  readonly leagueKey: string;
  readonly categories: readonly LeagueCategory[];
  readonly rosterSlots: readonly RosterSlot[];
  readonly seasonAddLimit: AddLimit;
  readonly weeklyAddLimit: AddLimit;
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

/** Adds used against a cap; cap and left are null when the league has no cap or it couldn't be read. */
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

/** Adds left under a cap; a team over it has none, never fewer. */
export function addsLeft(cap: number, used: number): number {
  return Math.max(cap - used, 0);
}

/** The cap as a number; null when the league has none or it couldn't be read. */
export function capOf(limit: AddLimit): number | null {
  return limit.kind === "limited" ? limit.cap : null;
}

function usage(used: number, limit: AddLimit): CapUsage {
  const cap = capOf(limit);
  return { used, cap, left: cap === null ? null : addsLeft(cap, used) };
}

/** How many adds a team has used and has left, this scoring week and this season. */
export function addUsage(
  team: Pick<TeamMoves, "addsThisWeek" | "addsThisSeason">,
  limits: Pick<LeagueRules, "weeklyAddLimit" | "seasonAddLimit">
): AddUsage {
  const { addsThisWeek: week, addsThisSeason: season } = team;
  return {
    thisWeek:
      week === null ? null : { week: week.week, ...usage(week.used, limits.weeklyAddLimit) },
    thisSeason: season === null ? null : usage(season, limits.seasonAddLimit),
  };
}
