/**
 * How many adds a plan may use this scoring week (FAN-249): the smallest of the
 * team's weekly adds left, its season adds left and the nights an add could
 * still help. A limit the league doesn't have is skipped; one that couldn't be
 * read is never guessed. Pure: no I/O, no clock.
 */
import {
  addsLeft,
  type AddLimit,
  type LeagueRules,
  type TeamMoves,
  type UnreadableLimit,
} from "./league-rules";

/** Why a limit's balance isn't known: the cap, the team's count, or a count Yahoo gave for another scoring week. */
export type UnreadableBalanceReason =
  `cap-${UnreadableLimit["reason"]}` | "usage-unread" | "usage-other-week";

/** One limit for one team: what is left, that there is no limit, or why it isn't known. */
export type AddBalance =
  | {
      readonly kind: "limited";
      readonly cap: number;
      readonly used: number;
      readonly left: number;
    }
  | { readonly kind: "unlimited" }
  | { readonly kind: "unreadable"; readonly reason: UnreadableBalanceReason };

/** A team's weekly and season balances, each read on its own. */
export interface AddBalances {
  readonly weekly: AddBalance;
  readonly season: AddBalance;
}

/** The two limits Yahoo can set on adds. */
export type AddLimitName = keyof AddBalances;

/** The most adds a plan may use, with what decides it; or the limits that couldn't be read. */
export type AddAllowance =
  | {
      readonly kind: "known";
      /** A ceiling, not a target. 0 is a real zero. */
      readonly adds: number;
      /** How many distinct eligible nights there are. */
      readonly nights: number;
      /** Every term equal to `adds`: weekly, season, then nights. */
      readonly limitedBy: readonly (AddLimitName | "nights")[];
    }
  | {
      readonly kind: "unreadable";
      readonly limits: readonly {
        readonly limit: AddLimitName;
        readonly reason: UnreadableBalanceReason;
      }[];
    };

const LIMITS: readonly AddLimitName[] = ["weekly", "season"];

function balance(
  limit: AddLimit,
  used: number | null,
  unread: UnreadableBalanceReason = "usage-unread"
): AddBalance {
  if (limit.kind === "unlimited") {
    return { kind: "unlimited" };
  }
  if (limit.kind === "unreadable") {
    return { kind: "unreadable", reason: `cap-${limit.reason}` };
  }
  if (used === null) {
    return { kind: "unreadable", reason: unread };
  }
  return { kind: "limited", cap: limit.cap, used, left: addsLeft(limit.cap, used) };
}

/**
 * A team's weekly and season balances for the scoring week being planned.
 * Yahoo counts weekly adds per numbered scoring week, so a count for another
 * week says nothing about this one, and a 14-day week has one balance.
 */
export function addBalances(
  team: Pick<TeamMoves, "addsThisWeek" | "addsThisSeason">,
  rules: Pick<LeagueRules, "weeklyAddLimit" | "seasonAddLimit">,
  week: number
): AddBalances {
  const counted = team.addsThisWeek;
  return {
    weekly:
      counted !== null && counted.week !== week
        ? balance(rules.weeklyAddLimit, null, "usage-other-week")
        : balance(rules.weeklyAddLimit, counted?.used ?? null),
    season: balance(rules.seasonAddLimit, team.addsThisSeason),
  };
}

/**
 * The most adds a plan may use, given the dates (YYYY-MM-DD) on which an add
 * could still fill an open slot; a date listed twice counts once. An
 * unreadable limit makes the whole allowance unreadable, whatever the other says.
 */
export function addAllowance(
  balances: AddBalances,
  eligibleNights: readonly string[]
): AddAllowance {
  const unreadable = LIMITS.flatMap((limit) => {
    const one = balances[limit];
    return one.kind === "unreadable" ? [{ limit, reason: one.reason }] : [];
  });
  if (unreadable.length > 0) {
    return { kind: "unreadable", limits: unreadable };
  }
  const nights = new Set(eligibleNights).size;
  const terms = [
    ...LIMITS.flatMap((limit) => {
      const one = balances[limit];
      return one.kind === "limited" ? [{ name: limit, value: one.left }] : [];
    }),
    { name: "nights" as const, value: nights },
  ];
  const adds = Math.min(...terms.map(({ value }) => value));
  const limitedBy = terms.filter(({ value }) => value === adds).map(({ name }) => name);
  return { kind: "known", adds, nights, limitedBy };
}
