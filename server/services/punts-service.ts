import { ForbiddenError } from "../../shared/api/errors";
import type { PuntsResponse } from "../../shared/api/punts";
import type { OwnerScopedStorage } from "../storage/yahoo-token-storage";

type PuntsStorage = Pick<OwnerScopedStorage, "ownsLeague" | "getPunts" | "savePunts">;

/** The team whose punts are read or saved. */
interface PuntsTeam {
  readonly leagueKey: string;
  readonly teamKey: string;
}

async function requireLeague(storage: PuntsStorage, leagueKey: string): Promise<void> {
  if (!(await storage.ownsLeague(leagueKey))) {
    throw new ForbiddenError("League not available to this account");
  }
}

/** The user's saved punts for a team, in a league of theirs. */
export async function getPunts(storage: PuntsStorage, team: PuntsTeam): Promise<PuntsResponse> {
  await requireLeague(storage, team.leagueKey);
  const statIds = await storage.getPunts(team.leagueKey, team.teamKey);
  return { statIds: statIds === null ? null : [...statIds] };
}

/** Saves the user's punts for a team, in a league of theirs, and returns what is now stored. */
export async function savePunts(
  storage: PuntsStorage,
  team: PuntsTeam,
  statIds: readonly string[]
): Promise<PuntsResponse> {
  await requireLeague(storage, team.leagueKey);
  await storage.savePunts(team.leagueKey, team.teamKey, statIds);
  return { statIds: [...statIds] };
}
