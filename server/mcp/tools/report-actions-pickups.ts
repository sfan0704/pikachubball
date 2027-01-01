/**
 * The actions section's rankings (FAN-222): the available players scored
 * against the league's rostered players, for this week and for the season
 * apart. They sort by the numbers; whom to add is the reader's call (FAN-242).
 */
import {
  isOutForSeason,
  playerScore,
  rankHolds,
  REPORT_CUTOFFS,
  scoringPool,
  type LeagueCategory,
  type PeriodTotals,
} from "../../../shared/domain";
import { averagesOut } from "../period-totals";
import type { PoolPlayer } from "../player-pool";
import type { ActionsRead, PlayerPeriods } from "./report-actions-reads";
import { rankingOut, type PickupInputs, type Scales } from "./report-actions-ranking";
import { thisWeekOut } from "./report-actions-streaming";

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
    ...averagesOut(season, categories),
    last14: { gamesPlayed: form.last14Games, score: form.last14Score },
  };
}

/**
 * The available players either list may rank, each with the season totals both
 * use. Players out for the season are in neither; whoever is left out counts once.
 */
function candidatesOf({ available }: ActionsRead) {
  const { players } = available.pool;
  const returning = players.filter(
    ({ player }) => !isOutForSeason(player.injuryToday?.designation ?? null)
  );
  const all = returning.flatMap((row) => {
    const { playerKey } = row.player;
    const period = available.periods.season.get(playerKey);
    return period === undefined ? [] : [{ playerKey, period, row }];
  });
  const candidates = all.filter(
    ({ period }) => period.gamesPlayed >= REPORT_CUTOFFS.pickupMinGames
  );
  return {
    candidates,
    leftOut: {
      outForSeason: players.length - returning.length,
      tooFewGames: all.length - candidates.length,
    },
  };
}

/** The available players ranked for this week and for the season. */
export function pickupsOut(inputs: PickupInputs) {
  const { read, categories, punts, scales } = inputs;
  const { candidates, leftOut } = candidatesOf(read);
  const byKey = new Map(candidates.map((candidate) => [candidate.playerKey, candidate]));
  const detail = (playerKey: string) => {
    const candidate = byKey.get(playerKey);
    if (candidate === undefined) {
      throw new Error("A ranked player isn't one of the candidates");
    }
    const form = formOf(playerKey, read.available.periods, inputs);
    return playerOut(candidate.row, { season: candidate.period, form }, categories);
  };
  const holds = rankHolds(scales.season, candidates, punts);
  return {
    availableThisWeek: thisWeekOut(inputs, { candidates, leftOut, detail }),
    availableThisSeason: {
      leftOut,
      ...rankingOut(holds, { name: "thisSeason", status: "verified" }, ({ playerKey }) =>
        detail(playerKey)
      ),
    },
  };
}
