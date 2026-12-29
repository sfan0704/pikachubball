import { describe, expect, it } from "vitest";
import type { TeamTable } from "@shared/domain";
import { shownOpponent } from "@/features/daily-stats/matchup-board";
import {
  boardDateLabel,
  chipParts,
  dateProblem,
  dayLabel,
  dayParam,
  latestWeek,
  pickerWeeks,
  shownDate,
  stepDay,
  stepWeek,
  weekOfDate,
} from "@/features/daily-stats/matchup-period";

// Wednesday, Nov 11, in week 5 of six Monday-to-Sunday weeks.
const TODAY = "2026-11-11";
const WEEKS = [
  { week: 1, start: "2026-10-12", end: "2026-10-18" },
  { week: 2, start: "2026-10-19", end: "2026-10-25" },
  { week: 3, start: "2026-10-26", end: "2026-11-01" },
  { week: 4, start: "2026-11-02", end: "2026-11-08" },
  { week: 5, start: "2026-11-09", end: "2026-11-15" },
  { week: 6, start: "2026-11-16", end: "2026-11-22" },
];

describe("the date a Matchup day shows", () => {
  it.each([
    ["today", TODAY],
    ["yesterday", "2026-11-10"],
    ["2026-11-05", "2026-11-05"],
    ["week", null],
  ] as const)("%s shows %s", (day, date) => {
    expect(shownDate(day, TODAY)).toBe(date);
  });

  it("names today by its word and any other day by its date", () => {
    expect(dayParam(TODAY, TODAY)).toBe("today");
    expect(dayParam("2026-11-10", TODAY)).toBe("2026-11-10");
  });
});

describe("weeks", () => {
  it("finds the week holding a date, on its first and last day", () => {
    expect(weekOfDate(WEEKS, "2026-11-02")?.week).toBe(4);
    expect(weekOfDate(WEEKS, "2026-11-08")?.week).toBe(4);
    expect(weekOfDate(WEEKS, "2026-10-01")).toBeUndefined();
  });

  it("stops at the week holding today, or after the season at the last week", () => {
    expect(latestWeek(WEEKS, TODAY)?.week).toBe(5);
    expect(latestWeek(WEEKS, "2027-01-04")?.week).toBe(6);
    expect(latestWeek(WEEKS, "2026-10-01")).toBeUndefined();
  });
});

describe("why a date has no board", () => {
  it("has none for a day still to come or outside the season", () => {
    expect(dateProblem(WEEKS, "2026-11-12", TODAY)).toBe("Thu, Nov 12 hasn't happened yet.");
    expect(dateProblem(WEEKS, "2026-10-01", TODAY)).toBe("Thu, Oct 1 isn't in a scoring week.");
  });

  it("has a board for today and any season day before it", () => {
    expect(dateProblem(WEEKS, TODAY, TODAY)).toBeNull();
    expect(dateProblem(WEEKS, "2026-10-12", TODAY)).toBeNull();
  });
});

describe("stepping a day", () => {
  it("steps back and forward one day, across a week's edge", () => {
    expect(stepDay(WEEKS, "2026-11-09", TODAY, -1)).toBe("2026-11-08");
    expect(stepDay(WEEKS, "2026-11-08", TODAY, 1)).toBe("2026-11-09");
  });

  it("stops at today and at the season's first day", () => {
    expect(stepDay(WEEKS, TODAY, TODAY, 1)).toBeNull();
    expect(stepDay(WEEKS, "2026-10-12", TODAY, -1)).toBeNull();
  });

  it("steps from a date outside the season to the season's nearest end", () => {
    expect(stepDay(WEEKS, "2026-10-01", TODAY, 1)).toBe("2026-10-12");
    expect(stepDay(WEEKS, "2026-10-01", TODAY, -1)).toBeNull();
    expect(stepDay(WEEKS, "2026-11-20", TODAY, -1)).toBe(TODAY);
    expect(stepDay(WEEKS, "2026-11-20", TODAY, 1)).toBeNull();
  });

  it("stops at the last day of a finished season", () => {
    expect(stepDay(WEEKS, "2026-11-22", "2027-01-04", 1)).toBeNull();
    expect(stepDay(WEEKS, "2026-12-01", "2027-01-04", -1)).toBe("2026-11-22");
  });

  it("can't step without weeks", () => {
    expect(stepDay([], TODAY, TODAY, -1)).toBeNull();
  });
});

describe("stepping a week", () => {
  it("steps between week 1 and the week holding today", () => {
    expect(stepWeek(WEEKS, 4, TODAY, 1)).toBe(5);
    expect(stepWeek(WEEKS, 5, TODAY, 1)).toBeNull();
    expect(stepWeek(WEEKS, 2, TODAY, -1)).toBe(1);
    expect(stepWeek(WEEKS, 1, TODAY, -1)).toBeNull();
  });

  it("can't step before the season starts", () => {
    expect(stepWeek(WEEKS, 1, "2026-10-01", 1)).toBeNull();
  });
});

describe("the picker", () => {
  it("lists started weeks newest first, each with its days up to today", () => {
    const weeks = pickerWeeks(WEEKS, TODAY);
    expect(weeks.map(({ week }) => week.week)).toEqual([5, 4, 3, 2, 1]);
    expect(weeks[0].dates).toEqual(["2026-11-09", "2026-11-10", TODAY]);
    expect(weeks[1].dates).toHaveLength(7);
  });

  it("names each chip by weekday and day of the month, today as Today", () => {
    expect(chipParts("2026-11-05", TODAY)).toEqual({ weekday: "Thu", month: "Nov", day: "5" });
    expect(chipParts(TODAY, TODAY)).toEqual({ weekday: "Today", month: "Nov", day: "11" });
  });
});

describe("labels", () => {
  it("reads today, yesterday and older dates", () => {
    expect(dayLabel(TODAY, TODAY)).toBe("Today");
    expect(dayLabel("2026-11-10", TODAY)).toBe("Yesterday · Nov 10");
    expect(dayLabel("2026-11-05", TODAY)).toBe("Thu, Nov 5");
  });

  it("titles the board with the date, or Today", () => {
    expect(boardDateLabel(TODAY, TODAY)).toBe("Today");
    expect(boardDateLabel("2026-11-10", TODAY)).toBe("Tue, Nov 10");
  });
});

describe("the opponent shown", () => {
  const table = {
    teams: [1, 2, 3, 8].map((n) => ({ teamKey: `t.${n}`, teamName: `Team ${n}` })),
    pairings: [{ teamKeys: ["t.3", "t.8"], winnerTeamKey: null, isTied: false }],
  } as unknown as TeamTable;

  it("is the picked team, else Yahoo's opponent", () => {
    expect(shownOpponent(table, "t.3", "t.2")).toEqual({
      opponentKey: "t.2",
      realOpponentKey: "t.8",
    });
    expect(shownOpponent(table, "t.3", null).opponentKey).toBe("t.8");
  });

  it("ignores a picked team from a link that isn't another team in the league", () => {
    expect(shownOpponent(table, "t.3", "t.99").opponentKey).toBe("t.8");
    expect(shownOpponent(table, "t.3", "t.3").opponentKey).toBe("t.8");
  });

  it("uses the picked team before the table arrives, so both rosters load at once", () => {
    expect(shownOpponent(undefined, "t.3", "t.2")).toEqual({
      opponentKey: "t.2",
      realOpponentKey: null,
    });
  });

  it("shows the first other team in a bye week", () => {
    expect(shownOpponent({ ...table, pairings: [] }, "t.3", null).opponentKey).toBe("t.1");
  });
});
