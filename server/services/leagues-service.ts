import { ForbiddenError } from "../../shared/api/errors";
import type { UserLeague } from "../../shared/api/leagues";
import type { Clock } from "../utils/clock";
import type { OwnerScopedStorage } from "../storage/yahoo-token-storage";
import type { FantasyDataSource } from "../fantasy/fantasy-data-source";

type LeagueStorage = Pick<OwnerScopedStorage, "listUserLeagues" | "replaceUserLeagues">;
type LeagueSource = Pick<FantasyDataSource, "listLeagues">;

/** How long a list of only finished leagues is trusted before Yahoo is asked about a new season. */
const ROLLOVER_CHECK_MS = 24 * 60 * 60 * 1000;

/** Replaces the user's stored leagues with the ones Yahoo lists now; rows Yahoo dropped go. */
export async function syncLeagues(storage: LeagueStorage, dataSource: LeagueSource): Promise<void> {
  const fromYahoo = await dataSource.listLeagues();
  await storage.replaceUserLeagues(
    fromYahoo.map((league) => ({
      leagueKey: league.leagueKey,
      teamKey: league.teamKey,
      name: league.name,
      season: league.season,
      status: league.status,
    }))
  );
}

/**
 * Nothing stored means the sign-in sync didn't finish. Only finished leagues,
 * synced more than a day ago, means a new season may have opened since.
 */
function needsSync(stored: readonly UserLeague[], now: number): boolean {
  if (stored.length === 0) {
    return true;
  }
  return stored.every(
    (league) =>
      league.status === "finished" && now - Date.parse(league.syncedAt) > ROLLOVER_CHECK_MS
  );
}

/** The user's stored leagues, synced from Yahoo first when asked to or when they are due. */
export async function listLeagues(
  storage: LeagueStorage,
  dataSource: LeagueSource,
  refresh: boolean,
  clock: Clock
): Promise<UserLeague[]> {
  if (!refresh) {
    const stored = await storage.listUserLeagues();
    if (!needsSync(stored, clock.now())) {
      return stored;
    }
  }
  await syncLeagues(storage, dataSource);
  return storage.listUserLeagues();
}

/**
 * The user's leagues as Yahoo lists them now, kept to those stored for the
 * user, which are the ones every league check allows. For agents, whose
 * tokens can't read the stored list itself.
 */
export async function listCheckedLeagues(
  storage: Pick<OwnerScopedStorage, "ownsLeague">,
  dataSource: LeagueSource
) {
  const leagues = await dataSource.listLeagues();
  const allowed = await Promise.all(leagues.map((league) => storage.ownsLeague(league.leagueKey)));
  return leagues.filter((_, index) => allowed[index]);
}

/** The user's league as Yahoo lists it now: their own team in it, and whether its season is on. */
export async function findOwnLeague(dataSource: LeagueSource, leagueKey: string) {
  const league = (await dataSource.listLeagues()).find((entry) => entry.leagueKey === leagueKey);
  if (league === undefined) {
    throw new ForbiddenError("You have no team in that league; call list_leagues");
  }
  return league;
}

/** The user's own team in a league, from Yahoo's list of their teams. */
export async function findOwnTeamKey(dataSource: LeagueSource, leagueKey: string): Promise<string> {
  return (await findOwnLeague(dataSource, leagueKey)).teamKey;
}
