import { describe, expect, it } from "vitest";
import {
  addAllowance,
  type AddBalance,
  addBalances,
  type AddLimit,
  type AddLimitName,
} from "../../../shared/domain";

const WEEK = 9;
const UNLIMITED = { kind: "unlimited" } as const;
const MISSING = { kind: "unreadable", reason: "missing" } as const;
const MALFORMED = { kind: "unreadable", reason: "malformed" } as const;
const cap = (value: number): AddLimit => ({ kind: "limited", cap: value });
const left = (value: number | null): AddBalance =>
  value === null ? UNLIMITED : { kind: "limited", cap: 100, used: 100 - value, left: value };

/** That many dates in a row, from the last days of a month into the next one. */
const nights = (count: number) =>
  Array.from({ length: count }, (_, day) =>
    new Date(Date.UTC(2026, 11, 28 + day)).toISOString().slice(0, 10)
  );

const team = (week: number | null, season: number | null) => ({
  addsThisWeek: week === null ? null : { week: WEEK, used: week },
  addsThisSeason: season,
});

describe("addBalances", () => {
  it.each<[string, AddLimit, AddLimit, AddBalance, AddBalance]>([
    [
      "both limited",
      cap(4),
      cap(65),
      { kind: "limited", cap: 4, used: 1, left: 3 },
      { kind: "limited", cap: 65, used: 30, left: 35 },
    ],
    [
      "only the week limited",
      cap(4),
      UNLIMITED,
      { kind: "limited", cap: 4, used: 1, left: 3 },
      UNLIMITED,
    ],
    [
      "only the season limited",
      UNLIMITED,
      cap(65),
      UNLIMITED,
      { kind: "limited", cap: 65, used: 30, left: 35 },
    ],
    ["neither limited", UNLIMITED, UNLIMITED, UNLIMITED, UNLIMITED],
  ])("reads each limit on its own: %s", (_name, weekly, season, week, year) => {
    const rules = { weeklyAddLimit: weekly, seasonAddLimit: season };
    expect(addBalances(team(1, 30), rules, WEEK)).toEqual({ weekly: week, season: year });
  });

  it("leaves none, never fewer, at or over a cap, and under a cap of 0", () => {
    const over = addBalances(
      team(5, 65),
      { weeklyAddLimit: cap(4), seasonAddLimit: cap(65) },
      WEEK
    );
    expect([over.weekly, over.season]).toMatchObject([{ left: 0 }, { left: 0 }]);
    const none = addBalances(team(0, 0), { weeklyAddLimit: cap(0), seasonAddLimit: cap(0) }, WEEK);
    expect([none.weekly, none.season]).toMatchObject([{ left: 0 }, { left: 0 }]);
  });

  it("says why a balance isn't known", () => {
    const limited = { weeklyAddLimit: cap(4), seasonAddLimit: cap(65) };
    expect(addBalances(team(null, null), limited, WEEK)).toEqual({
      weekly: { kind: "unreadable", reason: "usage-unread" },
      season: { kind: "unreadable", reason: "usage-unread" },
    });
    expect(
      addBalances(team(1, 30), { weeklyAddLimit: MISSING, seasonAddLimit: MALFORMED }, WEEK)
    ).toEqual({
      weekly: { kind: "unreadable", reason: "cap-missing" },
      season: { kind: "unreadable", reason: "cap-malformed" },
    });
  });

  it("doesn't use a weekly count Yahoo gave for another scoring week", () => {
    const rules = { weeklyAddLimit: cap(4), seasonAddLimit: cap(65) };
    expect(addBalances(team(4, 30), rules, WEEK + 1)).toMatchObject({
      weekly: { kind: "unreadable", reason: "usage-other-week" },
      season: { left: 35 },
    });
  });

  it("needs no count where there is no limit", () => {
    const rules = { weeklyAddLimit: UNLIMITED, seasonAddLimit: UNLIMITED };
    expect(addBalances(team(null, null), rules, WEEK)).toEqual({
      weekly: UNLIMITED,
      season: UNLIMITED,
    });
  });
});

describe("addAllowance", () => {
  it("matches counting adds one at a time in all 1,215 cases", () => {
    /** Spends one add a night until a limit or the nights run out. */
    const counted = (week: number | null, season: number | null, open: number) => {
      let adds = 0;
      while (adds < open && adds !== week && adds !== season) {
        adds += 1;
      }
      return adds;
    };
    let cases = 0;
    for (let open = 0; open <= 14; open += 1) {
      for (const week of [0, 1, 2, 3, 4, 5, 7, 14, null]) {
        for (const season of [0, 1, 2, 3, 4, 7, 14, 65, null]) {
          const allowance = addAllowance(
            { weekly: left(week), season: left(season) },
            nights(open)
          );
          expect(allowance, `${week}/${season}/${open}`).toMatchObject({
            kind: "known",
            adds: counted(week, season, open),
            nights: open,
          });
          cases += 1;
        }
      }
    }
    expect(cases).toBe(1215);
  });

  it.each<[string, number | null, number | null, number, number, string[]]>([
    ["the week", 2, 30, 5, 2, ["weekly"]],
    ["the season", 4, 1, 5, 1, ["season"]],
    ["the nights", 4, 30, 2, 2, ["nights"]],
    ["the nights, with no limits", null, null, 6, 6, ["nights"]],
    ["every term that ties", 3, 3, 3, 3, ["weekly", "season", "nights"]],
    ["an exhausted week", 0, null, 5, 0, ["weekly"]],
    ["no open nights", 4, 30, 0, 0, ["nights"]],
  ])("names what decides: %s", (_name, week, season, open, adds, limitedBy) => {
    expect(addAllowance({ weekly: left(week), season: left(season) }, nights(open))).toEqual({
      kind: "known",
      adds,
      nights: open,
      limitedBy,
    });
  });

  it("shares one weekly balance across a 14-day scoring week", () => {
    const balances = { weekly: left(4), season: UNLIMITED };
    expect(addAllowance(balances, nights(14))).toMatchObject({ adds: 4, nights: 14 });
  });

  it("counts a night listed twice once", () => {
    const twice = [...nights(2), ...nights(2)];
    expect(addAllowance({ weekly: UNLIMITED, season: UNLIMITED }, twice)).toMatchObject({
      adds: 2,
      nights: 2,
    });
  });

  it("is unreadable when either limit is, even beside a 0, and names each one", () => {
    const unread: AddBalance = { kind: "unreadable", reason: "cap-missing" };
    const limits = (weekly: AddBalance, season: AddBalance): AddLimitName[] => {
      const allowance = addAllowance({ weekly, season }, nights(3));
      return allowance.kind === "unreadable" ? allowance.limits.map(({ limit }) => limit) : [];
    };
    expect(limits(unread, left(0))).toEqual(["weekly"]);
    expect(limits(UNLIMITED, unread)).toEqual(["season"]);
    expect(limits(unread, unread)).toEqual(["weekly", "season"]);
    expect(addAllowance({ weekly: unread, season: left(3) }, [])).toEqual({
      kind: "unreadable",
      limits: [{ limit: "weekly", reason: "cap-missing" }],
    });
  });
});
