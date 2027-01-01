/**
 * The user's own players in the actions section, as plain facts beside the
 * available ones (FAN-242): averages, form, minutes, rostered % and the games
 * left. Nothing here ranks them or says whom to drop; that is the reader's call.
 */
import { rosterLimit, startableDates, type PeriodTotals } from "../../../shared/domain";
import { averagesOut } from "../period-totals";
import { workedOutFact } from "../report-section";
import { datesLeft, isReserve, type RosterEntry } from "./report-actions-lineup";
import { formOf } from "./report-actions-pickups";
import type { PickupInputs } from "./report-actions-ranking";
import type { ActionsRead } from "./report-actions-reads";

/** Roster spots nobody holds, injured slots aside; null when the league has a slot the app doesn't know. */
function openRosterSpots(read: ActionsRead, roster: readonly RosterEntry[]): number | null {
  const limit = rosterLimit(read.rules.rosterSlots);
  return limit === null
    ? null
    : Math.max(limit - roster.filter(({ slot }) => !isReserve(read, slot)).length, 0);
}

/** When a player added now starts to count. */
function addsCountOut({ rules }: ActionsRead, leagueKey: string) {
  const id = `${leagueKey}.addsCount`;
  return rules.addsCountSameDay
    ? workedOutFact(id, "verified", {
        from: "same-day",
        meaning:
          "A free agent added today counts today if their game hasn't started; a waiver player counts from the day they clear, if the claim wins",
      })
    : workedOutFact(id, "not-checked", {
        from: null,
        reason: "Yahoo's settings for this league don't show when an add starts to count",
      });
}

const gamesOut = (dates: readonly string[] | null) =>
  dates === null ? null : { count: dates.length, dates };

/** One of the user's players, with the same facts as an available one; a number that wasn't read is null. */
function playerFacts(
  inputs: PickupInputs,
  { player, slot }: RosterEntry,
  lineupDates: readonly string[] | null
) {
  const { read, categories } = inputs;
  const { playerKey } = player;
  const percent = read.rosteredPercents.get(playerKey);
  if (percent === undefined) {
    throw new Error("A roster player's rostered percentage wasn't read");
  }
  const averagesOf = (period: PeriodTotals | undefined) =>
    period
      ? averagesOut(period, categories)
      : { gamesPlayed: null, minutesPerGame: null, averages: null };
  const form = formOf(playerKey, read.rostered, inputs);
  return {
    playerKey,
    name: player.name,
    nbaTeam: player.nbaTeam,
    eligiblePositions: player.positions,
    selectedPosition: slot,
    inInjuredSlot: isReserve(read, slot),
    injury: player.injuryToday,
    rosteredPercent: percent,
    ...averagesOf(read.rostered.season.get(playerKey)),
    seasonScore: form.seasonScore,
    last14: { ...averagesOf(read.rostered.last14.get(playerKey)), score: form.last14Score },
    gamesLeft: gamesOut(datesLeft(read, player.nbaTeam)),
    lineupGamesLeft: gamesOut(lineupDates),
  };
}

/** The user's players in Yahoo's roster order, the spots nobody holds, and when an add starts to count. */
export function rosterOut(
  inputs: PickupInputs,
  {
    teamKey,
    leagueKey,
    roster,
  }: { teamKey: string; leagueKey: string; roster: readonly RosterEntry[] }
) {
  const { read, own } = inputs;
  const fitting = startableDates(own, own.mine, own.pool);
  return {
    addsCount: addsCountOut(read, leagueKey),
    openRosterSpots: openRosterSpots(read, roster),
    rosterFacts: workedOutFact(`${teamKey}.roster`, "verified", {
      // Which games fit depends on whom the user starts, so it is an estimate.
      lineupGames: fitting === null ? "not-checked" : "estimate",
      players: roster.map((entry) =>
        playerFacts(
          inputs,
          entry,
          // Nobody starts a player who is out, so none of their games fit.
          fitting === null ? null : (fitting.get(entry.player.playerKey) ?? [])
        )
      ),
    }),
  };
}
