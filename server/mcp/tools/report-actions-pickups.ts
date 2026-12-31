/**
 * The actions section's rankings and drop signals (FAN-222): the available
 * players scored against the league's rostered players, streams and holds
 * apart, and the user's own players compared with the free agents.
 */
import {
  bestFirst,
  dropSignal,
  mayPlay,
  minutesPerGame,
  perGameAverages,
  playerScore,
  rankHolds,
  rankStreams,
  REPORT_CUTOFFS,
  scoringPool,
  type ComparedPlayer,
  type LeagueCategory,
  type PeriodTotals,
  type PickupRanking,
  type RankedPlayer,
  type ScoringPool,
} from "../../../shared/domain";
import type { PoolPlayer } from "../player-pool";
import { findingFact, workedOutFact, type FactStatus } from "../report-section";
import { categoryValues } from "../tool-values";
import { openSlotDates, type OpenDay, type RosterEntry } from "./report-actions-lineup";
import type { ActionsRead, PlayerPeriods } from "./report-actions-reads";

/** The most rows each ranking returns; the whole pool would pass what an agent can read. */
export const RANKED_ROWS = 20;

/** The most free agents a drop signal names; it always gives how many there are. */
const NAMED_FREE_AGENTS = 5;

/** What the rankings and signals are worked out from. */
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

/** A player as the drop signal compares them; a period that wasn't read has no score. */
function compared(
  playerKey: string,
  injury: string | null,
  periods: Pick<PlayerPeriods, "season" | "last14">,
  { scales, punts }: { scales: Scales; punts: ReadonlySet<string> }
): ComparedPlayer {
  const season = periods.season.get(playerKey);
  const last14 = periods.last14.get(playerKey);
  return {
    playerKey,
    injury,
    seasonScore: season ? playerScore(scales.season, season, punts) : null,
    last14Score: last14 ? playerScore(scales.last14, last14, punts) : null,
    last14Games: last14?.gamesPlayed ?? null,
  };
}

/** What comparing a team's players takes: their totals, the scales and the punts. */
type RosterInputs = Pick<PickupInputs, "punts" | "scales"> & {
  readonly read: { readonly rostered: Pick<PlayerPeriods, "season" | "last14"> };
};

/** A team's players as the drop signal and the drop order compare them, by player key. */
export function comparedRoster(
  { read, punts, scales }: RosterInputs,
  roster: readonly RosterEntry[]
) {
  return new Map(
    roster.map(({ player: { playerKey, name, injuryToday }, slot }) => [
      playerKey,
      {
        ...compared(playerKey, injuryToday?.designation ?? null, read.rostered, { scales, punts }),
        name,
        slot,
      },
    ])
  );
}

/** Best season score first. */
const byScore = bestFirst<ComparedPlayer>(
  ({ seasonScore }) => seasonScore,
  ({ playerKey }) => playerKey
);

/** Who the player is and what they average, as both rankings show them. */
function playerOut(
  { player, ownership, rostered }: PoolPlayer,
  { season, last14 }: { season: PeriodTotals; last14: ComparedPlayer },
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
    last14: { gamesPlayed: last14.last14Games, score: last14.last14Score },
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
export function candidatesOf({ available }: ActionsRead) {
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

/** The user's roster, each player with the drop signal and the numbers behind it. */
function dropSignals(
  inputs: PickupInputs,
  roster: readonly RosterEntry[],
  freeAgents: readonly ComparedPlayer[]
) {
  const { read } = inputs;
  const pool = { players: [...freeAgents].sort(byScore), complete: read.available.pool.complete };
  const names = new Map(
    read.available.pool.players.map(({ player }) => [player.playerKey, player.name])
  );
  return [...comparedRoster(inputs, roster).values()].map((player) => {
    const { playerKey, name, slot } = player;
    const { result, numbers } = dropSignal(player, pool);
    return {
      playerKey,
      name,
      selectedPosition: slot,
      ...findingFact(`${playerKey}.drop`, {
        result,
        numbers: {
          injury: numbers.injury,
          seasonScore: numbers.seasonScore,
          last14Score: numbers.last14Score,
          last14Games: numbers.last14Games,
          betterFreeAgents: numbers.betterFreeAgents.length,
          bestOfThem: numbers.betterFreeAgents
            .slice(0, NAMED_FREE_AGENTS)
            .map((key) => ({ playerKey: key, name: names.get(key) ?? null })),
          undecidedFreeAgents: numbers.undecidedFreeAgents,
          freeAgentsCompared: numbers.freeAgentsCompared,
          poolComplete: numbers.poolComplete,
        },
      }),
    };
  });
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

/** Every available player as the drop signal compares them, by player key. */
function comparedAvailable({ available }: ActionsRead, rules: Parameters<typeof compared>[3]) {
  return new Map(
    available.pool.players.map(({ player }) => [
      player.playerKey,
      compared(player.playerKey, player.injuryToday?.designation ?? null, available.periods, rules),
    ])
  );
}

/** Streaming pickups, long-term holds and the drop signals for the user's roster. */
export function pickupsOut(inputs: PickupInputs, roster: readonly RosterEntry[]) {
  const { read, categories, punts, scales } = inputs;
  const { candidates, tooFewGames } = candidatesOf(read);
  const available = comparedAvailable(read, { scales, punts });
  const byKey = new Map(candidates.map((candidate) => [candidate.playerKey, candidate]));
  const detail = ({ playerKey }: RankedPlayer) => {
    const candidate = byKey.get(playerKey);
    const last14 = available.get(playerKey);
    if (candidate === undefined || last14 === undefined) {
      throw new Error("A ranked player isn't one of the candidates");
    }
    return playerOut(candidate.row, { season: candidate.period, last14 }, categories);
  };
  const streams = streamsOf(inputs, candidates, scales.season);
  const freeAgents = read.available.pool.players
    .filter(({ ownership }) => ownership.kind === "freeAgent")
    .flatMap(({ player }) => available.get(player.playerKey) ?? []);
  return {
    streamingPickups: {
      leftOut: { tooFewGames, out: streams.out },
      // Which categories are in play is a pace, so the streaming order is an estimate too.
      ...rankingOut(streams.ranking, { name: "stream", status: "estimate" }, (row) => ({
        ...detail(row),
        openSlotGames: { count: row.games, dates: streams.dates.get(row.playerKey) ?? [] },
      })),
    },
    longTermHolds: {
      leftOut: { tooFewGames },
      ...rankingOut(
        rankHolds(scales.season, candidates, punts),
        { name: "hold", status: "verified" },
        detail
      ),
    },
    dropSignals: dropSignals(inputs, roster, freeAgents),
  };
}
