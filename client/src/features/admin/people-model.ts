import {
  MAX_GRANT_PEOPLE,
  type AccessGrant,
  type AdminActivity,
  type AdminPerson,
} from "@shared/api/admin";

const AGENT_NO_ACCESS = "agent-no-access";

/** Where a person stands with the agent tools. */
export type AccessStatus = "active" | "ended" | typeof AGENT_NO_ACCESS | "none";

/** The People tab's filters. */
export type PeopleFilter = "all" | "has-access" | typeof AGENT_NO_ACCESS;

/** The filters in the order the bar shows them, with their words. */
export const PEOPLE_FILTERS: ReadonlyArray<{
  readonly value: PeopleFilter;
  readonly label: string;
}> = [
  { value: "all", label: "All" },
  { value: "has-access", label: "Has access" },
  { value: AGENT_NO_ACCESS, label: "Agent, no access" },
];

/** The badge each status shows; a person with neither access nor agents shows none. */
export const STATUS_LABELS: Readonly<Record<AccessStatus, string | null>> = {
  active: "Active",
  ended: "Ended",
  [AGENT_NO_ACCESS]: "Agent, no access",
  none: null,
};

/** The end date the grant sheet starts on: after every league's playoffs (Howard, 2026-12-29). */
export const END_OF_SEASON = "2027-04-30";

const EASTERN = "America/New_York";

/** The person's agent-tools grant, if they have one. */
export function agentGrant(person: AdminPerson): AccessGrant | undefined {
  return person.access.find((grant) => grant.feature === "agent_connector");
}

/**
 * Active until the grant's end date, Ended after it (it stays listed until
 * Howard extends or revokes it). The start isn't checked: the console's grants
 * start the moment they are made, by the database's clock, which a page's
 * clock may trail by a moment. Without a grant, connected agents are worth a
 * flag: those people lose their agent when the check is turned on.
 */
export function accessStatus(person: AdminPerson, now: number): AccessStatus {
  const grant = agentGrant(person);
  if (grant) {
    return grant.endsAt !== null && Date.parse(grant.endsAt) <= now ? "ended" : "active";
  }
  return person.connectedAgents > 0 ? AGENT_NO_ACCESS : "none";
}

/** The people a filter keeps. */
export function filterPeople(
  people: readonly AdminPerson[],
  filter: PeopleFilter,
  now: number
): AdminPerson[] {
  if (filter === "all") {
    return [...people];
  }
  const wanted: AccessStatus = filter === "has-access" ? "active" : AGENT_NO_ACCESS;
  return people.filter((person) => accessStatus(person, now) === wanted);
}

/** People with access now can't be ticked: changing their end date is its own action. */
export function canTick(person: AdminPerson, now: number): boolean {
  return accessStatus(person, now) !== "active";
}

/** The ticked ids after ticking or unticking one; never more than one grant holds. */
export function toggleTicked(ticked: readonly string[], userId: string): string[] {
  if (ticked.includes(userId)) {
    return ticked.filter((id) => id !== userId);
  }
  return ticked.length >= MAX_GRANT_PEOPLE ? [...ticked] : [...ticked, userId];
}

/** Select all: the first people that can be ticked, up to one grant's worth; or none when all are ticked. */
export function tickAll(
  visible: readonly AdminPerson[],
  ticked: readonly string[],
  now: number
): string[] {
  const tickable = visible.filter((person) => canTick(person, now)).map((person) => person.userId);
  const allTicked = tickable.length > 0 && tickable.every((id) => ticked.includes(id));
  return allTicked ? [] : tickable.slice(0, MAX_GRANT_PEOPLE);
}

/** The ticked people still shown, so a filter or league change can't grant someone out of sight. */
export function tickedInView(ticked: readonly string[], visible: readonly AdminPerson[]): string[] {
  const shown = new Set(visible.map((person) => person.userId));
  return ticked.filter((id) => shown.has(id));
}

/** The name a person goes by in the console. */
export function personName(person: Pick<AdminPerson, "profileName" | "email">): string {
  return person.profileName ?? person.email ?? "No name";
}

/** "Dec 29", in the US Eastern days the rest of the app uses. */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: EASTERN,
  });
}

/** "Apr 30, 2027" */
export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: EASTERN,
  });
}

/** When a grant ends, in words; null without a grant. */
export function endsLabel(grant: AccessGrant | undefined): string | null {
  if (!grant) {
    return null;
  }
  return grant.endsAt === null ? "No end" : longDate(grant.endsAt);
}

/** A phone row's third line: "Ends Apr 30, 2027 · 1 agent · joined Nov 2", leaving out what doesn't apply. */
export function personDetails(person: AdminPerson, { withEnd }: { withEnd: boolean }): string[] {
  const grant = agentGrant(person);
  let ends: string | null = null;
  if (withEnd && grant) {
    ends = grant.endsAt === null ? "No end" : `Ends ${longDate(grant.endsAt)}`;
  }
  const agents =
    person.connectedAgents > 0
      ? `${person.connectedAgents} ${person.connectedAgents === 1 ? "agent" : "agents"}`
      : null;
  return [ends, agents, `joined ${shortDate(person.signedUpAt)}`].filter(
    (part): part is string => part !== null
  );
}

const EASTERN_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: EASTERN,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

function easternDateAndHour(time: number): { date: string; hour: string } {
  const parts = Object.fromEntries(
    EASTERN_PARTS.formatToParts(time).map((part) => [part.type, part.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: parts.hour ?? "" };
}

/** Today's US Eastern date, "2026-12-29": the earliest end a date picker offers is tomorrow. */
export function easternDate(time: number): string {
  return easternDateAndHour(time).date;
}

/**
 * The last second of a US Eastern day as an ISO time, so access lasts all of
 * the day Howard picked. US Eastern is four or five hours behind UTC.
 */
export function endOfEasternDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  for (const offset of [4, 5]) {
    const time = Date.UTC(year, month - 1, day, 23 + offset, 59, 59);
    const eastern = easternDateAndHour(time);
    if (eastern.date === date && eastern.hour === "23") {
      return new Date(time).toISOString();
    }
  }
  throw new Error(`Not a calendar date: ${date}`);
}

/** The ISO end date of a US Eastern date, as the date picker shows it ("2027-04-30"). */
export function endDateValue(iso: string): string {
  return easternDate(Date.parse(iso));
}

/** What Activity says an action was. */
const ACTION_LABELS: Readonly<Record<AdminActivity["action"], string>> = {
  grant: "Granted",
  change_end: "Changed end",
  revoke: "Revoked",
};

/** One Activity row: a grant to several people at once is one row. */
export interface ActivityLine {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
}

/** Actions done together (one grant to many people) share their time, action and end date. */
function sameChange(a: AdminActivity, b: AdminActivity): boolean {
  return a.at === b.at && a.action === b.action && a.endsAt === b.endsAt;
}

/** The person an action was about, by the name People shows; deleted accounts have no name left. */
function activityName(userId: string | null, names: ReadonlyMap<string, string>): string {
  return (userId !== null && names.get(userId)) || "Deleted account";
}

/** The Activity tab's rows, newest first, naming people as People does. */
export function activityLines(
  activity: readonly AdminActivity[],
  people: readonly AdminPerson[]
): ActivityLine[] {
  const names = new Map(people.map((person) => [person.userId, personName(person)]));
  const groups: AdminActivity[][] = [];
  for (const entry of activity) {
    const last = groups.at(-1);
    if (last && sameChange(last[0], entry)) {
      last.push(entry);
    } else {
      groups.push([entry]);
    }
  }
  return groups.map((group, index) => {
    const [first] = group;
    const who = group.map((entry) => activityName(entry.userId, names)).join(", ");
    const ends =
      first.action === "revoke"
        ? ""
        : ` · ends ${first.endsAt === null ? "never" : longDate(first.endsAt)}`;
    return {
      key: `${first.at}-${index}`,
      title: `${ACTION_LABELS[first.action]} · ${who}`,
      detail: `${shortDate(first.at)}${ends}`,
    };
  });
}
