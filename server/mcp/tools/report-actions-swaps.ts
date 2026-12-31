/**
 * The actions section's drop order, lineup games left and swap comparison
 * (FAN-235): who is weakest, and whether any pickup in their place beats
 * keeping the add. Rules are in shared/domain/report-drop-order.ts and
 * report-swaps.ts; this file only gathers what they need and shapes the answer.
 */
import {
  addUsage,
  bestPickups,
  compareSwaps,
  datesFrom,
  gamesThatFit,
  mayPlay,
  oneGameScore,
  rankDrops,
  REPORT_CUTOFFS,
  swapCheck,
  type LineupWeek,
  type PeriodTotals,
  type RankedDrop,
  type Swap,
  type SwapPlayer,
  type SwapReason,
  type TeamPace,
} from "../../../shared/domain";
import type { PoolPlayer } from "../player-pool";
import { findingFact, workedOutFact } from "../report-section";
import { canStart, datesLeft, type RosterEntry } from "./report-actions-lineup";
import { candidatesOf, compared, type PickupInputs } from "./report-actions-pickups";
import type { ActionsRead } from "./report-actions-reads";

/** The user's team, as the comparison needs it. */
interface SwapTeam {
  readonly leagueKey: string;
  readonly teamKey: string;
  readonly roster: readonly RosterEntry[];
  /** Null without an opponent this week. */
  readonly pace: TeamPace | null;
}

const slotKind = ({ rules }: ActionsRead, slot: string) =>
  rules.rosterSlots.find(({ position }) => position === slot)?.kind ?? null;

/** Whether the slot holds injured or not-active players, so dropping one frees no spot for an add. */
const isReserve = (read: ActionsRead, slot: string) =>
  ["injured", "not-active"].includes(slotKind(read, slot) ?? "");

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

/** What one of the player's games adds in the categories that count this week. */
function oneGameOf(
  { scales, punts, categoriesInPlay }: PickupInputs,
  season: PeriodTotals | undefined
): number | null {
  return season ? oneGameScore(scales.season, season, punts, categoriesInPlay) : null;
}

/** The user's players as the comparison takes them; null when the schedule lacks one of them. */
function rosterPlayers(inputs: PickupInputs, roster: readonly RosterEntry[]): SwapPlayer[] | null {
  const { read } = inputs;
  const players = roster.map((entry) => {
    const { playerKey, positions, nbaTeam } = entry.player;
    const dates = datesLeft(read, nbaTeam);
    const season = read.rostered.season.get(playerKey);
    return dates === null
      ? null
      : {
          playerKey,
          positions,
          season: season ?? null,
          oneGame: oneGameOf(inputs, season),
          dates: canStart(read, entry) ? dates : [],
        };
  });
  return players.includes(null) ? null : players.filter((player) => player !== null);
}

/** The available players who may play and have enough games, a waiver player only from the day they clear. */
function pickupPlayers(inputs: PickupInputs): SwapPlayer[] {
  const { read } = inputs;
  return candidatesOf(read).candidates.flatMap(({ playerKey, period, row }) => {
    const { player, ownership } = row;
    const dates = datesLeft(read, player.nbaTeam);
    if (dates === null || !mayPlay(player.injuryToday?.designation ?? null)) {
      return [];
    }
    const from = ownership.kind === "waivers" ? ownership.clearsOn : read.today;
    return {
      playerKey,
      positions: player.positions,
      season: period,
      oneGame: oneGameOf(inputs, period),
      dates: dates.filter((date) => date >= from),
    };
  });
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

/** The fewest adds left, this week or this season; null when neither has a known cap. */
function addsLeft({ rules }: ActionsRead, teamKey: string): number | null {
  const team = rules.teams.find((entry) => entry.teamKey === teamKey);
  const usage = team ? addUsage(team, rules) : null;
  const left = [usage?.thisWeek?.left, usage?.thisSeason?.left].flatMap((count) => count ?? []);
  return left.length === 0 ? null : Math.min(...left);
}

const NOT_CHECKED = "not-checked";

/** When a player added now starts to count. */
function addsCountOut({ rules }: ActionsRead, leagueKey: string) {
  const id = `${leagueKey}.addsCount`;
  return rules.addsCountSameDay
    ? workedOutFact(id, "verified", {
        from: "same-day",
        meaning:
          "A free agent added today counts today if their game hasn't started; a waiver player counts from the day they clear, if the claim wins",
      })
    : workedOutFact(id, NOT_CHECKED, {
        from: null,
        reason: "Yahoo's settings for this league don't show when an add starts to count",
      });
}

type DropOrder = ReturnType<typeof rankDrops>;

/** The drop order, each player with the numbers behind the place and the games left that fit the lineup. */
function dropOrderOut(
  inputs: PickupInputs,
  { teamKey, roster }: SwapTeam,
  order: DropOrder,
  fitting: ReturnType<typeof gamesThatFit>
) {
  const { read, punts, scales } = inputs;
  const entryOf = (playerKey: string) => {
    const entry = roster.find(({ player }) => player.playerKey === playerKey);
    if (entry === undefined) {
      throw new Error("The drop order holds a player who isn't on the roster");
    }
    return entry;
  };
  const about = (playerKey: string) => {
    const { player, slot } = entryOf(playerKey);
    const injury = player.injuryToday?.designation ?? null;
    const { seasonScore, last14Score } = compared(playerKey, injury, read.rostered, {
      scales,
      punts,
    });
    const dates = fitting?.get(playerKey) ?? null;
    return {
      playerKey,
      name: player.name,
      selectedPosition: slot,
      inInjuredSlot: isReserve(read, slot),
      injury,
      seasonScore,
      last14Score,
      last14Games: read.rostered.last14.get(playerKey)?.gamesPlayed ?? null,
      lineupGamesLeft: dates === null ? null : { count: dates.length, dates },
    };
  };
  return workedOutFact(`${teamKey}.dropOrder`, "verified", {
    lineupGames: fitting === null ? NOT_CHECKED : "estimate",
    players: order.ranked.map(({ playerKey, rank, strength, basis }) => ({
      rank,
      strength,
      basis,
      ...about(playerKey),
    })),
    unranked: order.unranked.map(({ playerKey, reason }) => ({ reason, ...about(playerKey) })),
  });
}

const cannotTell = (reason: SwapReason) => ({ result: NOT_CHECKED, reason }) as const;

/** What settles the answer before any swap is weighed. */
function settledBy(
  { read, punts, categoriesInPlay }: PickupInputs,
  { pace }: SwapTeam,
  { roster, drops }: { roster: SwapPlayer[] | null; drops: readonly (string | null)[] }
): { result: "no" | "not-checked"; reason: SwapReason } | null {
  if (pace === null) {
    return cannotTell("no-opponent");
  }
  if ([...categoriesInPlay].every((statId) => punts.has(statId))) {
    return { result: "no", reason: "no-category-in-play" };
  }
  if (read.rules.addsCountSameDay === null) {
    return cannotTell("add-start-unknown");
  }
  if (roster === null) {
    return cannotTell("lineup-unknown");
  }
  return drops.length === 0 ? cannotTell("no-drop-candidate") : null;
}

/** The weakest players whose drop frees a spot, or nobody when a spot is already open. */
function dropsToTry(
  read: ActionsRead,
  { roster }: SwapTeam,
  ranked: readonly RankedDrop[],
  openSpots: number | null
): (string | null)[] {
  if (openSpots !== null && openSpots > 0) {
    return [null];
  }
  const slotOf = new Map(roster.map(({ player, slot }) => [player.playerKey, slot]));
  return ranked
    .map(({ playerKey }) => playerKey)
    .filter((playerKey) => !isReserve(read, slotOf.get(playerKey) ?? ""))
    .slice(0, REPORT_CUTOFFS.swapDrops);
}

/** One swap with names, and only the numbers that differ from keeping the add. */
function swapOut(
  { add, drop, score, ...numbers }: Swap,
  pool: ReadonlyMap<string, PoolPlayer>,
  roster: readonly RosterEntry[]
) {
  const added = pool.get(add);
  const dropped = roster.find(({ player }) => player.playerKey === drop);
  return {
    gain: score,
    add: { playerKey: add, name: added?.player.name ?? null, owner: added?.ownership ?? null },
    drop: dropped ? { playerKey: dropped.player.playerKey, name: dropped.player.name } : null,
    ...numbers,
  };
}

/** The drop order, when an add starts to count, and each swap beside keeping the add. */
export function swapsOut(inputs: PickupInputs, team: SwapTeam) {
  const { read, categories, punts, categoriesInPlay, scales } = inputs;
  const { roster, teamKey, leagueKey, pace } = team;
  const order = rankDrops(
    roster.map(({ player: { playerKey } }) => ({
      ...compared(playerKey, null, read.rostered, { scales, punts }),
      last14Games: read.rostered.last14.get(playerKey)?.gamesPlayed ?? null,
    }))
  );
  const week = lineupWeek(read, roster);
  const players = rosterPlayers(inputs, roster);
  const fitting = players === null ? null : gamesThatFit(week, players);
  const openSpots = openRosterSpots(read, roster);
  const drops = dropsToTry(read, team, order.ranked, openSpots);
  const settled = settledBy(inputs, team, { roster: fitting === null ? null : players, drops });
  const swaps =
    settled !== null || players === null || pace === null
      ? []
      : (compareSwaps(
          {
            week,
            roster: players,
            pace,
            categories: categories.filter(
              ({ statId }) => categoriesInPlay.has(statId) && !punts.has(statId)
            ),
          },
          pickupPlayers(inputs),
          drops
        ) ?? []);
  const { reason, ...check } = swapCheck({
    swaps,
    addsLeft: addsLeft(read, teamKey),
    poolComplete: read.available.pool.complete,
    settled,
  });
  const pool = new Map(read.available.pool.players.map((row) => [row.player.playerKey, row]));
  return {
    addsCount: addsCountOut(read, leagueKey),
    dropOrder: dropOrderOut(inputs, team, order, fitting),
    swapComparison: {
      ...findingFact(`${teamKey}.swap`, check, "estimate"),
      reason,
      openRosterSpots: openSpots,
      leftOut: "Keeper prices and value after this week",
      swaps: bestPickups(swaps).map((swap) => swapOut(swap, pool, roster)),
    },
  };
}
