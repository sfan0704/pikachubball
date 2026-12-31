/**
 * The daily report's sell-high and drop signals (FAN-220). They are evidence
 * only: the reader makes the final call, and nothing here says to sell or drop.
 */
import { categoryEntry } from "./categories";
import { perGameAverages, versusAverage, type PeriodTotals } from "./daily-stats";
import { minutesPerGame } from "./recent-form";
import { allOf, atLeast, checked, known, type Check, type Condition } from "./report-check";
import { REPORT_CUTOFFS } from "./report-cutoffs";
import { statOf } from "./stat-value";
import type { LeagueCategory } from "./team-table";

/** A player's season totals and last-14-day totals (`totalsFromGames`). */
export interface PlayerForm {
  readonly season: PeriodTotals;
  readonly last14: PeriodTotals;
}

/** Yahoo's stat ids behind shooting efficiency. */
const SHOOTING = { points: "12", fieldGoalAttempts: "3", freeThrowAttempts: "6" } as const;

/**
 * The categories that shooting well raises: made shots and points (4, 7, 10,
 * 12) and the three percentages (5, 8, 11).
 */
const SCORING_STAT_IDS: ReadonlySet<string> = new Set(["4", "5", "7", "8", "10", "11", "12"]);

/** The share of free throws that end a trip to the line, as true shooting % counts them. */
const FREE_THROW_WEIGHT = 0.44;

/**
 * Points per shooting attempt, halved so it reads like a percentage (true
 * shooting %): one number for twos, threes and free throws, built only from
 * stats that a standard league's game log carries. Null when unknown.
 */
function shootingEfficiency({ line }: PeriodTotals): number | null {
  const [points, shots, freeThrows] = [
    SHOOTING.points,
    SHOOTING.fieldGoalAttempts,
    SHOOTING.freeThrowAttempts,
  ].map((statId) => statOf(line, statId));
  if (points.kind !== "value" || shots.kind !== "value" || freeThrows.kind !== "value") {
    return null;
  }
  const attempts = 2 * (shots.value + FREE_THROW_WEIGHT * freeThrows.value);
  return attempts === 0 ? null : points.value / attempts;
}

/** The categories the app can build from player stats; the signals leave the others out. */
function buildable(categories: readonly LeagueCategory[]): LeagueCategory[] {
  return categories.filter((category) => category.makeup.kind !== "unavailable");
}

/** The categories either period has no data for. A ratio with no attempts is measured: it just has no value. */
function missingCategories(
  categories: readonly LeagueCategory[],
  periods: readonly PeriodTotals[]
): string[] {
  return categories
    .filter((category) =>
      periods.some(({ line }) => categoryEntry(line, category).kind !== "value")
    )
    .map((category) => category.statId);
}

/** The numbers behind the sell-high signal; categories are Yahoo stat ids. */
export interface SellHighNumbers {
  readonly last14Games: number;
  /** Categories whose last-14-day average is well above, or well below, season. */
  readonly wellAbove: readonly string[];
  readonly wellBelow: readonly string[];
  /** Categories with data missing on either side; a ratio with no attempts isn't missing. */
  readonly unknown: readonly string[];
  readonly seasonMinutes: number | null;
  readonly last14Minutes: number | null;
  readonly seasonShooting: number | null;
  readonly last14Shooting: number | null;
}

function sellHighNumbers(
  { season, last14 }: PlayerForm,
  categories: readonly LeagueCategory[]
): SellHighNumbers {
  const seasonAverages = perGameAverages(season, categories);
  const recentAverages = perGameAverages(last14, categories);
  const being = (wanted: "better" | "worse") =>
    categories
      .filter(
        (category) =>
          versusAverage(
            category,
            recentAverages[category.statId],
            seasonAverages[category.statId]
          ) === wanted
      )
      .map((category) => category.statId);
  return {
    last14Games: last14.gamesPlayed,
    wellAbove: being("better"),
    wellBelow: being("worse"),
    unknown: missingCategories(categories, [season, last14]),
    seasonMinutes: minutesPerGame(season),
    last14Minutes: minutesPerGame(last14),
    seasonShooting: shootingEfficiency(season),
    last14Shooting: shootingEfficiency(last14),
  };
}

/** Whether enough categories are well above season, whichever way the unknown ones would fall. */
function wellAboveSeason({ wellAbove, wellBelow, unknown }: SellHighNumbers): Condition {
  const net = wellAbove.length - wellBelow.length;
  if (net - unknown.length >= REPORT_CUTOFFS.sellHighNetCategories) {
    return true;
  }
  return net + unknown.length >= REPORT_CUTOFFS.sellHighNetCategories ? null : false;
}

/** Whether the gain comes from shooting: more points per attempt, and mostly in scoring categories. */
function gainFromShooting(numbers: SellHighNumbers): Condition {
  const scoring = numbers.wellAbove.filter((statId) => SCORING_STAT_IDS.has(statId)).length;
  // Each unknown category could be one more gain, from scoring or not.
  const unknown = numbers.unknown.length;
  const gains = numbers.wellAbove.length + unknown;
  const share = (count: number) =>
    gains > 0 && count / gains >= REPORT_CUTOFFS.sellHighScoringShare;
  const mostlyScoring = share(scoring) ? true : share(scoring + unknown) ? null : false;
  // The tolerance keeps float noise from deciding a gain exactly at the cut-off.
  const shootingUp = known(
    numbers.last14Shooting,
    numbers.seasonShooting,
    (recent, season) => recent - season + 1e-9 >= REPORT_CUTOFFS.sellHighShootingGain
  );
  return allOf([shootingUp, mostlyScoring]);
}

/**
 * Sell-high signal: the last 14 days are well above season, minutes are flat,
 * and the gain comes from shooting. A teammate's absence isn't one of its
 * reasons: FAN-219 dropped it after testing it on this season's games.
 */
export function sellHighSignal(
  form: PlayerForm,
  categories: readonly LeagueCategory[]
): Check<SellHighNumbers> {
  const numbers = sellHighNumbers(form, buildable(categories));
  const flatMinutes = known(
    numbers.last14Minutes,
    numbers.seasonMinutes,
    (recent, season) => Math.abs(recent - season) < REPORT_CUTOFFS.sellHighFlatMinutes
  );
  if (form.last14.gamesPlayed < REPORT_CUTOFFS.recentMinGames) {
    return checked(null, numbers);
  }
  return checked(
    allOf([wellAboveSeason(numbers), flatMinutes, gainFromShooting(numbers)]),
    numbers
  );
}

/**
 * A player as the drop signal compares them. The scores are the pickup
 * ranking's, one per period: higher is better, on one scale for every player
 * compared, and null when unknown.
 */
export interface ComparedPlayer {
  readonly playerKey: string;
  /** Yahoo's injury tag today; null when healthy. */
  readonly injury: string | null;
  readonly seasonScore: number | null;
  readonly last14Score: number | null;
  /** Null when the player's last 14 days weren't read, which is different from no games. */
  readonly last14Games: number | null;
}

/** The free agents to compare with; `complete` is false when the pool wasn't read to its end. */
export interface FreeAgentPool {
  readonly players: readonly ComparedPlayer[];
  readonly complete: boolean;
}

/** The numbers behind the drop signal. */
export interface DropNumbers {
  readonly injury: string | null;
  readonly seasonScore: number | null;
  readonly last14Score: number | null;
  readonly last14Games: number | null;
  /** Healthy free agents who score higher over both periods, in the order given. */
  readonly betterFreeAgents: readonly string[];
  /** Healthy free agents a missing score leaves undecided. */
  readonly undecidedFreeAgents: number;
  readonly freeAgentsCompared: number;
  readonly poolComplete: boolean;
}

/** Whether the player has enough games in the last 14 days to judge form by; null when they weren't read. */
const enoughRecentGames = ({ last14Games }: ComparedPlayer) =>
  known(last14Games, REPORT_CUTOFFS.recentMinGames, (games, least) => games >= least);

/** Whether a free agent scores higher over both periods, with enough recent games to trust it. */
function isBetter(agent: ComparedPlayer, player: ComparedPlayer): Condition {
  const higher = (first: number, second: number) => first > second;
  return allOf([
    enoughRecentGames(agent),
    known(agent.seasonScore, player.seasonScore, higher),
    known(agent.last14Score, player.last14Score, higher),
  ]);
}

/**
 * Drop signal: healthy, and scoring below several healthy free agents over
 * both the season and the last 14 days. A pool that wasn't read to its end can
 * give a yes, but never a no.
 */
export function dropSignal(player: ComparedPlayer, pool: FreeAgentPool): Check<DropNumbers> {
  const healthy = pool.players.filter((agent) => agent.injury === null);
  const results = healthy.map((agent) => isBetter(agent, player));
  const numbers: DropNumbers = {
    injury: player.injury,
    seasonScore: player.seasonScore,
    last14Score: player.last14Score,
    last14Games: player.last14Games,
    betterFreeAgents: healthy
      .filter((_, index) => results[index] === true)
      .map((agent) => agent.playerKey),
    undecidedFreeAgents: results.filter((result) => result === null).length,
    freeAgentsCompared: healthy.length,
    poolComplete: pool.complete,
  };
  const several = atLeast(REPORT_CUTOFFS.dropBetterFreeAgents, results);
  return checked(
    allOf([
      player.injury === null,
      enoughRecentGames(player) === true ? true : null,
      several === false && !pool.complete ? null : several,
    ]),
    numbers
  );
}
