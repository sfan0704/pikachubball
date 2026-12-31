/**
 * What the report's rotations section reads (FAN-227): every player Yahoo
 * lists, rostered or not, then each NBA team's game logs and the starts behind
 * its role changes. One failed read costs only the teams or the date it was
 * for, and the result says which.
 */
import {
  latestGameDate,
  previousGame,
  rotationOn,
  type FoulsAndStart,
  type RotationPlayer,
} from "../../../shared/domain";
import { getFoulsAndStarts, type DailyStatsAccess } from "../../services/daily-stats-service";
import { readGameLogs } from "../game-logs";
import { MAX_POOL_PAGES, readPool, type PoolPlayer } from "../player-pool";

/** One NBA team as read: its players with their logs, and who played in its latest game. */
export interface TeamRotation {
  readonly nbaTeam: string;
  readonly players: readonly RotationPlayer[];
  /** The latest finished game up to the report date; null with none in the logs. */
  readonly latestGame: string | null;
  readonly rotation: readonly RotationPlayer[];
}

/** Whether each player started, by date, then by player key; a date that couldn't be read is missing. */
export type StartsByDate = ReadonlyMap<string, ReadonlyMap<string, FoulsAndStart["started"]>>;

/** Everything the section reads. */
export interface RotationsRead {
  readonly listed: ReadonlyMap<string, PoolPlayer>;
  /** False when Yahoo's player list wasn't read to its end, so any team may miss players. */
  readonly listComplete: boolean;
  /** The teams read whole, in name order. */
  readonly teams: readonly TeamRotation[];
  /** The teams with a failed read, in name order; none of their players are reported. */
  readonly teamsNotRead: readonly string[];
  readonly starts: StartsByDate;
  readonly fetchedAt: readonly string[];
}

/** The settled reads that worked; when none did, the first failure is thrown. */
function readOnes<T>(settled: readonly PromiseSettledResult<T>[]): T[] {
  const read = settled.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));
  const failure = settled.find((one) => one.status === "rejected");
  if (read.length === 0 && failure !== undefined) {
    throw failure.reason;
  }
  return read;
}

/** Every player Yahoo lists for the league, rostered and available, by player key. */
async function readEveryPlayer(access: DailyStatsAccess, leagueKey: string) {
  const reads = await Promise.all(
    (["owned", "available"] as const).map((status) =>
      readPool(access, leagueKey, { status, sort: "actualRank" }, MAX_POOL_PAGES)
    )
  );
  return {
    // A player added between the two reads is in both, once here.
    listed: new Map(
      reads.flatMap(({ players }) => players).map((row) => [row.player.playerKey, row])
    ),
    listComplete: reads.every(({ complete }) => complete),
    fetchedAt: reads.flatMap((read) => read.fetchedAt),
  };
}

/** One NBA team's players with their game logs, and who played in its latest game. */
async function readTeam(
  access: DailyStatsAccess,
  { leagueKey, reportDate }: RotationScope,
  nbaTeam: string,
  rows: readonly PoolPlayer[]
): Promise<TeamRotation & { fetchedAt: readonly string[] }> {
  const logs = await readGameLogs(
    access,
    leagueKey,
    rows.map(({ player }) => player.playerKey)
  );
  const players = rows.map(({ player: { playerKey, positions } }) => ({
    playerKey,
    positions,
    log: logs.byPlayer.get(playerKey)?.games ?? [],
  }));
  const latestGame = latestGameDate(players, reportDate);
  return {
    nbaTeam,
    players,
    latestGame,
    rotation: latestGame === null ? [] : rotationOn(players, latestGame),
    fetchedAt: logs.fetchedAt,
  };
}

/** Who started in each rotation's latest game, and in each player's game before it: one read per date. */
async function readStarts(
  access: DailyStatsAccess,
  leagueKey: string,
  teams: readonly TeamRotation[]
) {
  const keysByDate = new Map<string, string[]>();
  for (const { latestGame, rotation } of teams) {
    for (const { playerKey, log } of rotation) {
      const previous = latestGame === null ? null : previousGame(log, latestGame);
      for (const date of [latestGame, previous?.date]) {
        if (date) {
          keysByDate.set(date, [...(keysByDate.get(date) ?? []), playerKey]);
        }
      }
    }
  }
  const reads = readOnes(
    await Promise.allSettled(
      [...keysByDate].map(([date, keys]) => getFoulsAndStarts(access, leagueKey, date, keys))
    )
  );
  const starts: StartsByDate = new Map(
    reads.map(({ date, players }) => [
      date,
      new Map(players.map(({ playerKey, started }) => [playerKey, started])),
    ])
  );
  return { starts, fetchedAt: reads.map((read) => read.fetchedAt) };
}

/** The league, and the report's day. */
interface RotationScope {
  readonly leagueKey: string;
  readonly reportDate: string;
}

/** Everything the rotations section reads. */
export async function readRotations(
  access: DailyStatsAccess,
  scope: RotationScope
): Promise<RotationsRead> {
  const { listed, listComplete, fetchedAt } = await readEveryPlayer(access, scope.leagueKey);
  const byTeam = Map.groupBy(listed.values(), ({ player }) => player.nbaTeam);
  const names = [...byTeam.keys()].sort();
  const teams = readOnes(
    await Promise.allSettled(
      names.map((name) => readTeam(access, scope, name, byTeam.get(name) ?? []))
    )
  );
  const read = new Set(teams.map(({ nbaTeam }) => nbaTeam));
  const { starts, fetchedAt: startsAt } = await readStarts(access, scope.leagueKey, teams);
  return {
    listed,
    listComplete,
    teams,
    teamsNotRead: names.filter((name) => !read.has(name)),
    starts,
    fetchedAt: [...fetchedAt, ...teams.flatMap((team) => team.fetchedAt), ...startsAt],
  };
}
