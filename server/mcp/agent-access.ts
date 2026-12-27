import { leagueKeySchema } from "../../shared/api/daily-stats-values";
import { ForbiddenError, ValidationError } from "../../shared/api/errors";
import type { RequestContext } from "../http/request-context";

/** Whether a team key names a team of that league: `<league key>.t.<number>`. */
function isTeamOf(leagueKey: string, teamKey: string): boolean {
  const prefix = `${leagueKey}.t.`;
  return teamKey.startsWith(prefix) && /^\d+$/.test(teamKey.slice(prefix.length));
}

/**
 * The check every agent tool that names a league runs before any Yahoo call,
 * exactly like a browser request: the league must be one of the user's own
 * stored leagues (`load_request_access`), and a team key must be a team of
 * that league. Anything else, forged keys included, is FORBIDDEN without
 * calling Yahoo. Returns the league and team to read.
 */
export async function requireAgentLeague(
  context: Pick<RequestContext, "storage">,
  leagueKey: string,
  teamKey?: string
): Promise<{ leagueKey: string; teamKey: string | null }> {
  if (!leagueKeySchema.safeParse(leagueKey).success) {
    throw new ValidationError("leagueKey must look like 466.l.12345; call list_leagues");
  }
  if (teamKey !== undefined && !isTeamOf(leagueKey, teamKey)) {
    throw new ForbiddenError("That team isn't in that league; call list_leagues");
  }
  if (!(await context.storage.ownsLeague(leagueKey))) {
    throw new ForbiddenError("That league isn't one of yours; call list_leagues");
  }
  return { leagueKey, teamKey: teamKey ?? null };
}
