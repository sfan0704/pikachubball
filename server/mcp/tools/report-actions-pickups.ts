/**
 * The actions section's rankings (FAN-222): the available players scored
 * against the league's rostered players, for this week and for the season
 * apart. They sort by the numbers; whom to add is the reader's call (FAN-242).
 */
import {
  mayPlay,
  minutesPerGame,
  perGameAverages,
  playerScore,
  rankHolds,
  rankStreams,
  REPORT_CUTOFFS,
  scoringPool,
  type LeagueCategory,
  type PeriodTotals,
  type PickupRanking,
  type RankedPlayer,
  type ScoringPool,
} from "../../../shared/domain";
import type { PoolPlayer } from "../player-pool";
import { workedOutFact, type FactStatus } from "../report-section";
import { categoryValues } from "../tool-values";
import { openSlotDates, type OpenDay, type RosterEntry } from "./report-actions-lineup";
import type { ActionsRead, PlayerPeriods } from "./report-actions-reads";

/** The most rows each ranking returns; the whole pool would pass what an agent can read. */
export const RANKED_ROWS = 20;

/** What the rankings are worked out from. */
export interface PickupInputs {
  readonly read: ActionsRead;
  readonly categories: readonly LeagueCategory[];
  readonly punts: ReadonlySet<string>;
  /** Stat ids of the categories still in play, unchecked ones included. */
  readonly categoriesInPlay: ReadonlySet<string>;
  readonly days: readonly OpenDay[] | null;
  readonly scales: Scales;
}

/** The scales of both periods, each measured on the rostered players over that period. */
export interface Scales {
  readonly season: ScoringPool;
  readonly last14: ScoringPool;
}

/** Both scales, from every rostered player that was read. */
export function scalesOf(
  { rostered }: { readonly rostered: Pick<PlayerPeriods, "season" | "last14"> },
  categories: readonly LeagueCategory[]
): Scales {
  const poolOf = (periods: ReadonlyMap<string, PeriodTotals>) =>
    scoringPool(
      categories,
      [...periods].map(([playerKey, period]) => ({ playerKey, period }))
    );
  return { season: poolOf(rostered.season), last14: poolOf(rostered.last14) };
}

/** How a player's form compares: a period that wasn't read has no score. */
export function formOf(
  playerKey: string,
  periods: Pick<PlayerPeriods, "season" | "last14">,
  { scales, punts }: Pick<PickupInputs, "scales" | "punts">
) {
  const season = periods.season.get(playerKey);
  const last14 = periods.last14.get(playerKey);
  return {
    seasonScore: season ? playerScore(scales.season, season, punts) : null,
    last14Score: last14 ? playerScore(scales.last14, last14, punts) : null,
    last14Games: last14?.gamesPlayed ?? null,
  };
}

/** A team's players with their names and form, by player key. */
export function comparedRoster(
  {
    read,
    ...rules
  }: Pick<PickupInputs, "punts" | "scales"> & {
    readonly read: { readonly rostered: Pick<PlayerPeriods, "season" | "last14"> };
  },
  roster: readonly RosterEntry[]
) {
  return new Map(
    roster.map(({ player: { playerKey, name } }) => [
      playerKey,
      { playerKey, name, ...formOf(playerKey, read.rostered, rules) },
    ])
  );
}

/** Who the player is and what they average, as both rankings show them. */
function playerOut(
  { player, ownership, rostered }: PoolPlayer,
  { season, form }: { season: PeriodTotals; form: ReturnType<typeof formOf> },
  categories: readonly LeagueCategory[]
) {
  return {
    playerKey: player.playerKey,
    name: player.name,
    nbaTeam: player.nbaTeam,
    eligiblePositions: player.positions,
    injury: player.injuryToday,
    owner: ownership,
    rosteredPercent: rostered.percent,
    gamesPlayed: season.gamesPlayed,
    minutesPerGame: minutesPerGame(season),
    averages: categoryValues(perGameAverages(season, categories), categories),
    last14: { gamesPlayed: form.last14Games, score: form.last14Score },
  };
}

/** How many players have no rank, by reason. */
function unrankedCounts({ unranked }: PickupRanking<RankedPlayer>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { reason } of unranked) {
    counts[reason] = (counts[reason] ?? 0) + 1;
  }
  return counts;
}

/** A ranking's best rows with what it counted and how many players it left out, and why. */
function rankingOut<Row extends RankedPlayer>(
  ranking: PickupRanking<Row>,
  fact: { readonly name: string; readonly status: FactStatus },
  rowOut: (row: Row) => object
) {
  return {
    countedCategories: ranking.countedCategories,
    unscoredCategories: ranking.unscoredCategories,
    playersRanked: ranking.ranked.length,
    playersUnranked: unrankedCounts(ranking),
    players: ranking.ranked.slice(0, RANKED_ROWS).map((row) =>
      workedOutFact(`${row.playerKey}.${fact.name}`, fact.status, {
        rank: row.rank,
        score: row.score,
        ...rowOut(row),
        categoryScores: row.categoryScores,
      })
    ),
  };
}

/** The available players with enough games to rank, each with the season totals both rankings use. */
function candidatesOf({ available }: ActionsRead) {
  const all = available.pool.players.flatMap((row) => {
    const { playerKey } = row.player;
    const period = available.periods.season.get(playerKey);
    return period === undefined ? [] : [{ playerKey, period, row }];
  });
  const candidates = all.filter(
    ({ period }) => period.gamesPlayed >= REPORT_CUTOFFS.pickupMinGames
  );
  return { candidates, tooFewGames: all.length - candidates.length };
}

/** The streaming ranking over the players who may play, with the dates each would fill an open slot. */
function streamsOf(
  { read, punts, categoriesInPlay, days }: PickupInputs,
  candidates: ReturnType<typeof candidatesOf>["candidates"],
  scale: ScoringPool
) {
  const playing = candidates.filter(({ row }) =>
    mayPlay(row.player.injuryToday?.designation ?? null)
  );
  const dates = new Map(
    playing.flatMap(({ playerKey, row }) => {
      const fitting = openSlotDates(read, days, row);
      return fitting === null ? [] : [[playerKey, fitting] as const];
    })
  );
  const ranking = rankStreams(scale, playing, punts, {
    categoriesInPlay,
    openSlotGames: new Map([...dates].map(([playerKey, fitting]) => [playerKey, fitting.length])),
  });
  return { ranking, dates, out: candidates.length - playing.length };
}

/** The available players ranked for this week and for the season, and who is in either list. */
export function pickupsOut(inputs: PickupInputs) {
  const { read, categories, punts, scales } = inputs;
  const { candidates, tooFewGames } = candidatesOf(read);
  const byKey = new Map(candidates.map((candidate) => [candidate.playerKey, candidate]));
  const detail = ({ playerKey }: RankedPlayer) => {
    const candidate = byKey.get(playerKey);
    if (candidate === undefined) {
      throw new Error("A ranked player isn't one of the candidates");
    }
    const form = formOf(playerKey, read.available.periods, inputs);
    return playerOut(candidate.row, { season: candidate.period, form }, categories);
  };
  const streams = streamsOf(inputs, candidates, scales.season);
  const holds = rankHolds(scales.season, candidates, punts);
  const listed = [streams.ranking, holds].flatMap(({ ranked }) => ranked.slice(0, RANKED_ROWS));
  const body = {
    availableThisWeek: {
      leftOut: { tooFewGames, out: streams.out },
      // Which categories are in play is a pace, so this order is an estimate too.
      ...rankingOut(streams.ranking, { name: "thisWeek", status: "estimate" }, (row) => ({
        ...detail(row),
        openSlotGames: { count: row.games, dates: streams.dates.get(row.playerKey) ?? [] },
      })),
    },
    availableThisSeason: {
      leftOut: { tooFewGames },
      ...rankingOut(holds, { name: "thisSeason", status: "verified" }, detail),
    },
  };
  return { body, playerKeys: new Set(listed.map(({ playerKey }) => playerKey)) };
}
