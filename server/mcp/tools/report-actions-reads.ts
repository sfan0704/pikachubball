/**
 * What the report's actions section reads (FAN-222): both teams' week, the
 * league's rules, the schedule, every rostered player and the whole pool of
 * available players. Reads that don't need each other run together, and the
 * schedule shares its Yahoo pages with the rostered players' game logs.
 */
import {
  addDays,
  addBalances,
  reportLast14,
  totalsFromGames,
  type AddBalances,
  type LiveProgress,
  type LoggedGame,
  type PeriodTotals,
} from "../../../shared/domain";
import {
  getGameLogs,
  getRosteredGameLogs,
  getRosteredPercents,
  getSchedule,
  type DailyStatsAccess,
} from "../../services/daily-stats-service";
import { getLeagueRules } from "../../services/league-scope-service";
import type { ToolContext } from "../agent-tool";
import { readPeriodTotals } from "../period-totals";
import { MAX_POOL_PAGES, readPool, type PoolRead } from "../player-pool";
import { teamSchedules } from "../team-schedules";
import { rosterToday } from "./report-actions-lineup";
import { weekToDate } from "./team-day-players";

/** Players' totals for the season and the last 14 days, by player key; a player not listed is unknown. */
export interface PlayerPeriods {
  readonly season: ReadonlyMap<string, PeriodTotals>;
  readonly last14: ReadonlyMap<string, PeriodTotals>;
  readonly fetchedAt: readonly string[];
}

/** Players' game logs as Yahoo sent them, by player key. */
export type PlayerLogs = ReadonlyMap<string, readonly LoggedGame[]>;

/** The league, and the report's day: form ends on it, as in the player sections. */
export interface ReadScope {
  readonly leagueKey: string;
  readonly reportDate: string;
}

/** The listed players' season totals; empty without asking Yahoo when nobody is listed. */
async function seasonTotals(
  access: DailyStatsAccess,
  { leagueKey, reportDate }: ReadScope,
  playerKeys: readonly string[]
): Promise<{ byPlayer: ReadonlyMap<string, PeriodTotals>; fetchedAt: readonly string[] }> {
  if (playerKeys.length === 0) {
    return { byPlayer: new Map(), fetchedAt: [] };
  }
  const read = await readPeriodTotals(
    access,
    leagueKey,
    // Periods end the day before `today`, so on the report's day.
    { period: "season", today: addDays(reportDate, 1) },
    playerKeys
  );
  return { byPlayer: read.byPlayer, fetchedAt: [read.fetchedAt] };
}

const logsByPlayer = ({
  players,
}: {
  readonly players: readonly { playerKey: string; games: readonly LoggedGame[] }[];
}): PlayerLogs => new Map(players.map(({ playerKey, games }) => [playerKey, games]));

/** Every rostered player's totals, and whether every rostered player was read. */
export async function readRostered(
  access: DailyStatsAccess,
  scope: ReadScope
): Promise<PlayerPeriods & { readonly complete: boolean; readonly logs: PlayerLogs }> {
  const logs = await getRosteredGameLogs(access, scope.leagueKey);
  const season = await seasonTotals(
    access,
    scope,
    logs.players.map(({ playerKey }) => playerKey)
  );
  const dates = reportLast14(scope.reportDate);
  return {
    complete: logs.complete,
    logs: logsByPlayer(logs),
    season: season.byPlayer,
    last14: new Map(logs.players.map((log) => [log.playerKey, totalsFromGames(log.games, dates)])),
    fetchedAt: [logs.fetchedAt, ...season.fetchedAt],
  };
}

/** The available players with their totals; game logs are read only for those who have played this season. */
export async function readAvailable(
  access: DailyStatsAccess,
  scope: ReadScope
): Promise<{ pool: PoolRead; periods: PlayerPeriods; logs: PlayerLogs }> {
  const pool = await readPool(
    access,
    scope.leagueKey,
    { status: "available", sort: "actualRank", rankPeriod: "season" },
    MAX_POOL_PAGES
  );
  const season = await seasonTotals(
    access,
    scope,
    pool.players.map(({ player }) => player.playerKey)
  );
  const played = [...season.byPlayer].filter(([, totals]) => totals.gamesPlayed > 0);
  const last14 = new Map([...season.byPlayer].filter(([, totals]) => totals.gamesPlayed === 0));
  const fetchedAt = [...pool.fetchedAt, ...season.fetchedAt];
  let logs: PlayerLogs = new Map();
  if (played.length > 0) {
    const recent = await getGameLogs(
      access,
      scope.leagueKey,
      played.map(([playerKey]) => playerKey)
    );
    logs = logsByPlayer(recent);
    const dates = reportLast14(scope.reportDate);
    logs.forEach((games, playerKey) => last14.set(playerKey, totalsFromGames(games, dates)));
    fetchedAt.push(recent.fetchedAt);
  }
  return { pool, periods: { season: season.byPlayer, last14, fetchedAt }, logs };
}

/** Both teams' week, and the rostered % of the players on the user's team today. */
async function readWeek(
  access: DailyStatsAccess,
  { leagueKey }: ReadScope,
  teamKeys: readonly string[],
  today: string
) {
  const week = await weekToDate(access, leagueKey, teamKeys, today);
  const playerKeys = rosterToday({ week, today }, 0).map(({ player }) => player.playerKey);
  if (playerKeys.length === 0) {
    return { week, rosteredPercents: new Map<string, number | null>(), fetchedAt: week.fetchedAt };
  }
  const { players, fetchedAt } = await getRosteredPercents(access, leagueKey, playerKeys);
  return {
    week,
    /** Null for a player rostered in under 1% of leagues, as Yahoo gives no number then. */
    rosteredPercents: new Map(players.map(({ playerKey, percent }) => [playerKey, percent])),
    fetchedAt: [...week.fetchedAt, fetchedAt],
  };
}

/** The NBA teams whose game today has begun, and how far along the ones still playing are. */
function startedToday({ teams }: Awaited<ReturnType<typeof getSchedule>>, today: string) {
  const begun = new Set<string>();
  const live = new Map<string, LiveProgress>();
  for (const { nbaTeam, games } of teams) {
    for (const { state } of games.filter(({ date }) => date === today)) {
      if (state.kind !== "scheduled") {
        begun.add(nbaTeam);
      }
      if (state.kind === "live") {
        live.set(nbaTeam, state.progress);
      }
    }
  }
  return { begun, live };
}

/** Everything the actions section reads, for the user's team and this week's opponent (when there is one). */
export async function readActions(
  { storage, leagues, dailyStats, today: todayOf }: ToolContext,
  scope: ReadScope,
  teamKeys: readonly string[]
) {
  const { leagueKey } = scope;
  const access = dailyStats();
  const today = todayOf();
  const [rules, teams, rostered, available, schedules, schedule] = await Promise.all([
    getLeagueRules(storage, leagues, leagueKey),
    readWeek(access, scope, teamKeys, today),
    readRostered(access, scope),
    readAvailable(access, scope),
    teamSchedules(access, leagueKey, today),
    getSchedule(access, leagueKey),
  ]);
  return {
    today,
    reportDate: scope.reportDate,
    rules,
    week: teams.week,
    rosteredPercents: teams.rosteredPercents,
    rostered,
    available,
    schedules: schedules.byTeam,
    ...startedToday(schedule, today),
    fetchedAt: [
      rules.fetchedAt,
      schedule.fetchedAt,
      ...teams.fetchedAt,
      ...rostered.fetchedAt,
      ...available.periods.fetchedAt,
      ...schedules.fetchedAt,
    ],
  };
}

/** Everything the actions section reads. */
export type ActionsRead = Awaited<ReturnType<typeof readActions>>;

/** A team's weekly and season adds left; a team the league's rules don't list has no count to go by. */
export function addsOf({ rules, week }: ActionsRead, teamKey: string): AddBalances {
  const team = rules.teams.find((entry) => entry.teamKey === teamKey);
  return addBalances(team ?? { addsThisWeek: null, addsThisSeason: null }, rules, week.week.week);
}
