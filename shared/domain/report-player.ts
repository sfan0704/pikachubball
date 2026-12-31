/**
 * Everything the daily report's rules say about one player's game (FAN-221),
 * worked out from one read of their game log.
 */
import type { PeriodTotals } from "./daily-stats";
import { addDays } from "./nba-date";
import { lastDays, totalsFromGames } from "./recent-form";
import type { Check } from "./report-check";
import {
  blowoutCheck,
  findCause,
  foulTroubleCheck,
  minutesTrendCheck,
  normalMinutes,
  roleChangeCauseCheck,
  roleChangeCheck,
  type BlowoutNumbers,
  type CauseFinding,
  type FoulsAndStart,
  type FoulTroubleNumbers,
  type MinutesTrendNumbers,
  type ReportGame,
  type RoleChangeNumbers,
} from "./report-minutes";
import { sellHighSignal, type SellHighNumbers } from "./report-signals";
import type { StatValue } from "./stat-value";
import type { LeagueCategory } from "./team-table";

/** What the rules need to know about one player who played on the report date. */
export interface ReportedPlayer {
  readonly log: readonly ReportGame[];
  /** The player's game on the report date, from that log. */
  readonly game: ReportGame;
  readonly facts: FoulsAndStart;
  /** Whether they started their previous game; null when there is none. */
  readonly startedPrevious: StatValue<boolean> | null;
  readonly season: PeriodTotals;
}

/** Each rule's answer for one player's game, and the causes that matched. */
export interface PlayerFindings {
  readonly blowout: Check<BlowoutNumbers>;
  readonly foulTrouble: Check<FoulTroubleNumbers>;
  readonly roleChange: Check<RoleChangeNumbers>;
  readonly minutesTrend: Check<MinutesTrendNumbers>;
  readonly sellHigh: Check<SellHighNumbers>;
  readonly cause: CauseFinding;
}

/** The 14 dates ending on the report date. */
export function reportLast14(date: string): { from: string; to: string } {
  return lastDays(addDays(date, 1), 14);
}

/** Every rule on one player's game, with the last 14 days summed from the same log. */
export function playerFindings(
  { log, game, facts, startedPrevious, season }: ReportedPlayer,
  categories: readonly LeagueCategory[]
): PlayerFindings {
  const normal = normalMinutes(log, game.date);
  const blowout = blowoutCheck(game, normal);
  const foulTrouble = foulTroubleCheck(game, normal, facts);
  const roleChange = roleChangeCheck(facts.started, startedPrevious);
  return {
    blowout,
    foulTrouble,
    roleChange,
    minutesTrend: minutesTrendCheck(log, game.date),
    sellHigh: sellHighSignal(
      { season, last14: totalsFromGames(log, reportLast14(game.date)) },
      categories
    ),
    cause: findCause({
      blowout,
      "foul-trouble": foulTrouble,
      "role-change": roleChangeCauseCheck(roleChange, game, normal),
    }),
  };
}
