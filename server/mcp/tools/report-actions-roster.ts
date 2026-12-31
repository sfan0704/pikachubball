/**
 * The user's own players in the actions section, as plain facts beside the
 * available ones (FAN-242): averages, form, minutes, rostered % and the games
 * left. Nothing here ranks them or says whom to drop; that is the reader's call.
 */
import {
  datesFrom,
  gamesThatFit,
  minutesPerGame,
  oneGameScore,
  perGameAverages,
  type LineupWeek,
  type PeriodTotals,
  type LineupGamesPlayer,
} from "../../../shared/domain";
import { workedOutFact } from "../report-section";
import { categoryValues } from "../tool-values";
import { canStart, datesLeft, isReserve, type RosterEntry } from "./report-actions-lineup";
import { formOf, type PickupInputs } from "./report-actions-pickups";
import type { ActionsRead } from "./report-actions-reads";

/** The week's lineup from today, with the slots of started players taken. */
function lineupWeek(read: ActionsRead, roster: readonly RosterEntry[]): LineupWeek {
  return {
    dates: datesFrom(read.today, read.week.week.end),
    rosterSlots: read.rules.rosterSlots,
    locks: roster
      .filter(({ player, isStartingSlot }) => isStartingSlot && read.begun.has(player.nbaTeam))
      .map(({ slot }) => ({ date: read.today, slot })),
  };
}

/** The user's players as the week's lineup takes them; null when the schedule lacks one of them. */
function weekPlayers(
  { read, scales, punts, categoriesInPlay }: PickupInputs,
  roster: readonly RosterEntry[]
): LineupGamesPlayer[] | null {
  const players = roster.map((entry) => {
    const { playerKey, positions, nbaTeam } = entry.player;
    const dates = datesLeft(read, nbaTeam);
    const season = read.rostered.season.get(playerKey);
    return dates === null
      ? null
      : {
          playerKey,
          positions,
          oneGame: season ? oneGameScore(scales.season, season, punts, categoriesInPlay) : null,
          dates: canStart(read, entry) ? dates : [],
        };
  });
  return players.includes(null) ? null : players.filter((player) => player !== null);
}

/** Roster spots nobody holds, injured slots aside; null when the league has a slot the app doesn't know. */
function openRosterSpots(read: ActionsRead, roster: readonly RosterEntry[]): number | null {
  const slots = read.rules.rosterSlots;
  if (slots.some(({ kind }) => kind === null)) {
    return null;
  }
  const spots = slots
    .filter(({ kind }) => kind === "starting" || kind === "bench")
    .reduce((sum, { count }) => sum + count, 0);
  return Math.max(spots - roster.filter(({ slot }) => !isReserve(read, slot)).length, 0);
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
  const averagesOf = (period: PeriodTotals | undefined) => ({
    gamesPlayed: period?.gamesPlayed ?? null,
    minutesPerGame: period ? minutesPerGame(period) : null,
    averages: period ? categoryValues(perGameAverages(period, categories), categories) : null,
  });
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
  const { read } = inputs;
  const players = weekPlayers(inputs, roster);
  const fitting = players === null ? null : gamesThatFit(lineupWeek(read, roster), players);
  return {
    addsCount: addsCountOut(read, leagueKey),
    openRosterSpots: openRosterSpots(read, roster),
    rosterFacts: workedOutFact(`${teamKey}.roster`, "verified", {
      // Which games fit depends on whom the user starts, so it is an estimate.
      lineupGames: fitting === null ? "not-checked" : "estimate",
      players: roster.map((entry) =>
        playerFacts(inputs, entry, fitting?.get(entry.player.playerKey) ?? null)
      ),
    }),
  };
}
