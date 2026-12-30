import type { AdminPeopleResponse, AdminPerson } from "../../shared/api/admin";
import { ForbiddenError } from "../../shared/api/errors";
import type { FantasyDataSource } from "../fantasy/fantasy-data-source";
import type { RequestContext } from "../http/request-context";
import type { AdminAccess, StoredPerson } from "../storage/supabase-admin-access";

/** What listing the People tab needs. */
export interface AdminPeopleDependencies {
  readonly admin: Pick<AdminAccess, "listPeople">;
  readonly context: Pick<RequestContext, "storage">;
  /** The admin's own Yahoo reads, made only when a league is picked. */
  readonly fantasy: () => Pick<FantasyDataSource, "getSeason">;
}

function toPerson(person: StoredPerson, fantasyName: string | null): AdminPerson {
  return {
    userId: person.userId,
    profileName: person.profileName,
    email: person.email,
    fantasyName,
    signedUpAt: person.signedUpAt,
    access: person.access,
    connectedAgents: person.connectedAgents,
  };
}

/**
 * Everyone, or the people whose stored leagues include `leagueKey` with their
 * manager nickname there. The admin functions run first, so a non-admin is
 * refused before Yahoo is asked anything. The league must be one of the
 * admin's own; its teams are read live with the admin's Yahoo token and
 * nothing of them is stored.
 */
export async function listAdminPeople(
  { admin, context, fantasy }: AdminPeopleDependencies,
  leagueKey: string | null
): Promise<AdminPeopleResponse> {
  const people = await admin.listPeople();
  if (leagueKey === null) {
    return { leagueKey, people: people.map((person) => toPerson(person, null)) };
  }
  if (!(await context.storage.ownsLeague(leagueKey))) {
    throw new ForbiddenError("Pick one of your own leagues");
  }
  const table = await fantasy().getSeason(leagueKey);
  const nicknames = new Map(table.teams.map((team) => [team.teamKey, team.managerName]));
  const inLeague = people.flatMap((person) => {
    const membership = person.leagues.find((league) => league.leagueKey === leagueKey);
    return membership ? [toPerson(person, nicknames.get(membership.teamKey) ?? null)] : [];
  });
  return { leagueKey, people: inLeague };
}
