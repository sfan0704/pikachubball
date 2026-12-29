import { describe, expect, it } from "vitest";
import type { AdminActivity, AdminPerson } from "../../../shared/api/admin";
import {
  accessStatus,
  activityLines,
  canTick,
  easternDate,
  endDateValue,
  endOfEasternDay,
  endsLabel,
  filterPeople,
  personDetails,
  personName,
  tickAll,
  tickedInView,
  toggleTicked,
} from "../../../client/src/features/admin/people-model";
import { endIsValid, endsAtOf } from "../../../client/src/features/admin/EndChoice";

const NOW = Date.parse("2026-12-29T19:00:00Z");

function person(id: number, overrides: Partial<AdminPerson> = {}): AdminPerson {
  return {
    userId: `aaaaaaaa-aaaa-4aaa-8aaa-${String(id).padStart(12, "0")}`,
    profileName: `Person ${id}`,
    email: `p${id}@example.test`,
    fantasyName: null,
    signedUpAt: "2026-11-02T15:00:00Z",
    access: [],
    connectedAgents: 0,
    ...overrides,
  };
}

const grant = (endsAt: string | null, startsAt = "2026-12-01T00:00:00Z") => ({
  feature: "agent_connector" as const,
  startsAt,
  endsAt,
  grantedAt: startsAt,
  note: null,
});

const ACTIVE = person(1, { access: [grant("2027-05-01T03:59:59Z")], connectedAgents: 1 });
const ENDED = person(2, { access: [grant("2026-12-01T04:59:59Z", "2026-11-01T00:00:00Z")] });
const AGENT_ONLY = person(3, { connectedAgents: 2 });
const NOBODY = person(4);
const NOT_STARTED = person(5, { access: [grant(null, "2027-01-01T00:00:00Z")] });

describe("access status", () => {
  it.each([
    [ACTIVE, "active"],
    [ENDED, "ended"],
    [AGENT_ONLY, "agent-no-access"],
    [NOBODY, "none"],
    // The console's grants start when made; a start a moment ahead of the page's clock is still a grant.
    [NOT_STARTED, "active"],
  ] as const)("%#: %s", (who, status) => {
    expect(accessStatus(who, NOW)).toBe(status);
  });

  it("ends exactly at the end time", () => {
    expect(accessStatus(ACTIVE, Date.parse("2027-05-01T03:59:59Z"))).toBe("ended");
  });
});

describe("filters and ticking", () => {
  const everyone = [ACTIVE, ENDED, AGENT_ONLY, NOBODY];

  it("keeps everyone, only people with access, or agents without access", () => {
    expect(filterPeople(everyone, "all", NOW)).toEqual(everyone);
    expect(filterPeople(everyone, "has-access", NOW)).toEqual([ACTIVE]);
    expect(filterPeople(everyone, "agent-no-access", NOW)).toEqual([AGENT_ONLY]);
  });

  it("never ticks someone with access now, but does an ended grant", () => {
    expect(canTick(ACTIVE, NOW)).toBe(false);
    expect(canTick(ENDED, NOW)).toBe(true);
    expect(canTick(NOBODY, NOW)).toBe(true);
  });

  it("ticks and unticks, and stops at 30", () => {
    expect(toggleTicked([], "a")).toEqual(["a"]);
    expect(toggleTicked(["a", "b"], "a")).toEqual(["b"]);
    const thirty = Array.from({ length: 30 }, (_, index) => `id-${index}`);
    expect(toggleTicked(thirty, "one-more")).toEqual(thirty);
  });

  it("selects everyone who can be ticked, at most 30, then clears", () => {
    const many = Array.from({ length: 35 }, (_, index) => person(index + 10));
    const all = tickAll([ACTIVE, ...many], [], NOW);
    expect(all).toHaveLength(30);
    expect(all).not.toContain(ACTIVE.userId);

    const few = tickAll([ACTIVE, ENDED, NOBODY], [], NOW);
    expect(few).toEqual([ENDED.userId, NOBODY.userId]);
    expect(tickAll([ACTIVE, ENDED, NOBODY], few, NOW)).toEqual([]);
  });

  it("forgets ticks on people no longer shown", () => {
    expect(tickedInView([ENDED.userId, NOBODY.userId], [NOBODY])).toEqual([NOBODY.userId]);
  });
});

describe("words and dates", () => {
  it("names a person by profile name, then email", () => {
    expect(personName(ACTIVE)).toBe("Person 1");
    expect(personName({ profileName: null, email: "x@example.test" })).toBe("x@example.test");
    expect(personName({ profileName: null, email: null })).toBe("No name");
  });

  it("says when a grant ends", () => {
    expect(endsLabel(ACTIVE.access[0])).toBe("Apr 30, 2027");
    expect(endsLabel(grant(null))).toBe("No end");
    expect(endsLabel(undefined)).toBeNull();
  });

  it("writes a phone row's details, leaving out what doesn't apply", () => {
    expect(personDetails(ACTIVE, { withEnd: true })).toEqual([
      "Ends Apr 30, 2027",
      "1 agent",
      "joined Nov 2",
    ]);
    expect(personDetails(AGENT_ONLY, { withEnd: true })).toEqual(["2 agents", "joined Nov 2"]);
    expect(personDetails(person(6, { access: [grant(null)] }), { withEnd: true })).toEqual([
      "No end",
      "joined Nov 2",
    ]);
    expect(personDetails(ACTIVE, { withEnd: false })).toEqual(["1 agent", "joined Nov 2"]);
  });

  it("ends a picked day at its last second in US Eastern time, summer or winter", () => {
    expect(endOfEasternDay("2027-04-30")).toBe("2027-05-01T03:59:59.000Z");
    expect(endOfEasternDay("2027-01-15")).toBe("2027-01-16T04:59:59.000Z");
    expect(endDateValue("2027-05-01T03:59:59.000Z")).toBe("2027-04-30");
    expect(() => endOfEasternDay("2027-02-31")).toThrow();
  });

  it("knows today's US Eastern date", () => {
    expect(easternDate(Date.parse("2026-12-30T03:00:00Z"))).toBe("2026-12-29");
  });

  it("turns the end choice into an end time", () => {
    expect(endsAtOf({ kind: "season", date: "" })).toBe("2027-05-01T03:59:59.000Z");
    expect(endsAtOf({ kind: "none", date: "" })).toBeNull();
    expect(endsAtOf({ kind: "date", date: "2027-03-01" })).toBe("2027-03-02T04:59:59.000Z");
    expect(endIsValid({ kind: "date", date: "" }, "2026-12-29")).toBe(false);
    expect(endIsValid({ kind: "date", date: "2026-12-29" }, "2026-12-29")).toBe(false);
    expect(endIsValid({ kind: "date", date: "2026-12-30" }, "2026-12-29")).toBe(true);
    expect(endIsValid({ kind: "none", date: "" }, "2026-12-29")).toBe(true);
  });
});

describe("activity", () => {
  const at = "2026-12-29T18:00:00Z";
  const entry = (
    userId: string | null,
    action: AdminActivity["action"],
    endsAt: string | null,
    when = at
  ): AdminActivity => ({ at: when, action, userId, feature: "agent_connector", endsAt });

  it("puts a grant to several people on one line and names deleted accounts", () => {
    const lines = activityLines(
      [
        entry(ACTIVE.userId, "grant", "2027-05-01T03:59:59Z"),
        entry(NOBODY.userId, "grant", "2027-05-01T03:59:59Z"),
        entry(null, "revoke", null, "2026-12-28T18:00:00Z"),
        entry(ENDED.userId, "change_end", null, "2026-12-27T18:00:00Z"),
      ],
      [ACTIVE, ENDED, NOBODY]
    );

    expect(lines.map(({ title, detail }) => ({ title, detail }))).toEqual([
      { title: "Granted · Person 1, Person 4", detail: "Dec 29 · ends Apr 30, 2027" },
      { title: "Revoked · Deleted account", detail: "Dec 28" },
      { title: "Changed end · Person 2", detail: "Dec 27 · ends never" },
    ]);
  });
});
