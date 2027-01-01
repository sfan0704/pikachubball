/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from "vitest";
import {
  checkLines,
  gameCauses,
  reportGameText,
} from "../../../../client/src/features/report/player-findings";
import { puntedCategories } from "../../../../client/src/features/report/punts";
import { dayNotes } from "../../../../client/src/features/report/report-day-text";
import {
  countText,
  listText,
  minutesText,
  usualMinutesText,
} from "../../../../client/src/features/report/report-text";
import { scoreText } from "../../../../client/src/features/report/WeekDiffCard";
import {
  categoryColumns,
  differenceText,
  gameColumns,
} from "../../../../client/src/features/report/report-columns";
import { teamNight } from "../../../../client/src/features/report/last-night";
import {
  liveGamesText,
  playerDays,
  playerDaysText,
} from "../../../../client/src/features/report/week-report";
import { STANDARD_CATEGORIES } from "../../../support/builders";
import {
  BLOWOUT,
  buildActionsReport,
  buildFindings,
  buildPlayersReport,
  buildWeekRanking,
  buildReportedPlayer,
  TREND_UP,
} from "../../../support/daily-report";

const causes = (options: Parameters<typeof buildReportedPlayer>[2]) =>
  gameCauses(buildReportedPlayer(1, "A", options)).map(({ text, direction }) =>
    direction === null ? text : `${text} ${direction}`
  );
const detail = (label: string, findings: Parameters<typeof buildFindings>[0]) =>
  checkLines(buildReportedPlayer(1, "A", { findings })).find((line) => line.label === label);

describe("report text", () => {
  it("lists, counts and rounds", () => {
    expect([listText([]), listText(["a"]), listText(["a", "b", "c"])]).toEqual([
      "",
      "a",
      "a, b and c",
    ]);
    expect([
      countText(1, "foul"),
      countText(2, "foul"),
      countText(2, "category", "categories"),
    ]).toEqual(["1 foul", "2 fouls", "2 categories"]);
    expect([minutesText(28.6), minutesText(null)]).toEqual(["29", "—"]);
    expect([usualMinutesText(17.5), usualMinutesText(null)]).toEqual(["17.5", "—"]);
  });
});

describe("a player's findings in words", () => {
  it("gives the reason for the minutes first, then the trends", () => {
    expect(causes({ minutes: 29, findings: TREND_UP, shooting14: 1.2 })).toEqual([
      "min up",
      "hot 14 days",
    ]);
    expect(causes({ minutes: 21, findings: { ...TREND_UP, ...BLOWOUT } })).toEqual([
      "blowout",
      "min up",
    ]);
    const role = (started: boolean) =>
      causes({
        findings: {
          foulTrouble: { result: "yes", numbers: { fouls: 5, normalMinutes: 31 } },
          roleChange: { result: "yes", numbers: { started, startedPrevious: !started } },
          cause: { result: "verified", causes: ["foul-trouble", "role-change"] },
        },
      });
    expect(role(false)).toEqual(["5 fouls", "benched"]);
    expect(role(true)).toEqual(["5 fouls", "starting"]);
  });

  it("says unexplained only when the MIN cell is unusual and nothing else was found", () => {
    const unusual = { "2": [-8.4, 1] } as const;
    expect(causes({ unusual })).toEqual(["unexplained"]);
    expect(causes({ unusual, shooting14: 1.2 })).toEqual(["hot 14 days"]);
    expect(causes({ minutes: 26 })).toEqual([]);
    expect(causes({ minutes: 26, unusual: null })).toEqual([]);
  });

  it("names the game, with the score once it is known", () => {
    const game = { opponent: "UTA", home: false, result: "L" as const, score: "98-104" };
    expect(reportGameText(game)).toBe("L 98–104 @ UTA");
    expect(reportGameText({ opponent: "UTA", home: true })).toBe("vs UTA");
    expect(reportGameText(null)).toBe("");
  });
});

describe("what was checked", () => {
  it("lists every check, and never calls the teammate check a no", () => {
    expect(checkLines(buildReportedPlayer(1, "A"))).toEqual([
      { label: "Blowout", result: "no", detail: "6-point game" },
      { label: "Foul trouble", result: "no", detail: "2 fouls" },
      { label: "Role change", result: "no", detail: "Started both this game and the last" },
      { label: "Minutes trend", result: "no", detail: "31, 30, 33 min; 31.5 before" },
      {
        label: "Hot 14 days",
        result: "no",
        detail: "1.13 points per shot in 6 games, 1.12 this season",
      },
      { label: "Teammates", result: "not-checked", detail: "Who was out or back isn't read" },
    ]);
  });

  it.each([
    ["Blowout", { margin: null, normalMinutes: 30 }, "The final score is missing"],
    ["Blowout", { margin: 25, normalMinutes: null }, "Needs 3 earlier close games"],
    ["Blowout", { margin: 25, normalMinutes: 30 }, "The minutes are missing"],
  ])("says why %s wasn't checked: %j", (label, numbers, text) => {
    expect(detail(label, { blowout: { result: "not-checked", numbers } })).toMatchObject({
      result: "not-checked",
      detail: text,
    });
  });

  it.each([
    [{ fouls: null, normalMinutes: 30 }, "The fouls are missing"],
    [{ fouls: 5, normalMinutes: null }, "Needs 3 earlier close games"],
    [{ fouls: 5, normalMinutes: 30 }, "The minutes are missing"],
  ])("says why foul trouble wasn't checked: %j", (numbers, text) => {
    expect(
      detail("Foul trouble", { foulTrouble: { result: "not-checked", numbers } })?.detail
    ).toBe(text);
  });

  it("explains a lopsided game without short minutes, and a role change both ways", () => {
    expect(
      detail("Blowout", { blowout: { result: "no", numbers: { margin: 24, normalMinutes: 30 } } })
        ?.detail
    ).toBe("24-point game, but not short of minutes");
    const role = (result: "yes" | "no" | "not-checked", started: boolean | null) =>
      detail("Role change", {
        roleChange: { result, numbers: { started, startedPrevious: null } },
      })?.detail;
    expect([
      role("yes", true),
      role("yes", false),
      role("no", false),
      role("not-checked", null),
    ]).toEqual([
      "Started this game, not the one before",
      "Started the game before, not this one",
      "Off the bench in both games",
      "Who started this game or the one before is missing",
    ]);
  });

  it("says what a trend or hot-shooting check still needs", () => {
    const trend = (recentMinutes: (number | null)[]) =>
      detail("Minutes trend", {
        minutesTrend: {
          result: "not-checked",
          numbers: { direction: null, recentMinutes, earlierMedian: null, earlierGames: 5 },
        },
      })?.detail;
    expect([trend([30]), trend([30, null, 31])]).toEqual([
      "Needs 3 earlier close games",
      "Some games' minutes are missing",
    ]);
    const player = buildReportedPlayer(1, "A");
    const last14 = { ...player.form.last14, shootingEfficiency: null };
    const hot = checkLines({ ...player, form: { ...player.form, last14 } });
    expect(hot.find(({ label }) => label === "Hot 14 days")).toMatchObject({
      result: "not-checked",
      detail: "unknown points per shot in 6 games, 1.12 this season",
    });
  });
});

describe("the day's notes", () => {
  it("explains a day that isn't yesterday or counted last week, and says nothing otherwise", () => {
    expect(dayNotes({ yesterday: "reported", inCurrentWeek: true })).toEqual([]);
    expect(dayNotes({ yesterday: "reported", inCurrentWeek: null })).toEqual([]);
    expect(dayNotes({ yesterday: "no-games", inCurrentWeek: false }).map(({ tag }) => tag)).toEqual(
      ["No NBA games yesterday", "Last week's matchup"]
    );
    expect(dayNotes({ yesterday: "not-finished", inCurrentWeek: true })[0].tag).toBe(
      "Yesterday isn't final yet"
    );
  });
});

describe("a team's last day", () => {
  it("lists the most unusual game first, and names everyone else by what is known", () => {
    const { noted, rest } = teamNight(buildPlayersReport());
    expect(noted.map(({ player }) => player.name)).toEqual([
      "Casey Knoll",
      "Blake Knoll",
      "Devon Knoll",
      "Emery Knoll",
    ]);
    // A player without a game isn't listed.
    expect(rest).toEqual([
      "Normal night: A. Knoll, I. Knoll",
      "Too few games to compare: F. Knoll",
      "Did not play: G. Knoll",
    ]);
  });

  it("never says a player whom Yahoo leaves out didn't play", () => {
    const [idle] = buildPlayersReport().notPlayed.slice(1);
    const report = (reason: "unavailable" | "no-game") =>
      teamNight(buildPlayersReport({ players: [], notPlayed: [{ ...idle, reason }] })).rest;
    expect(report("unavailable")).toEqual(["Not known whether they played: H. Knoll"]);
    expect(report("no-game")).toEqual([]);
  });
});

describe("the columns", () => {
  const attempts = {
    statId: "3",
    displayName: "FGA",
    direction: "higher",
    makeup: { kind: "counting" },
  } as const;

  it("puts attempts under a percentage unless the league counts them", () => {
    const [fieldGoals, freeThrows] = categoryColumns([...STANDARD_CATEGORIES, attempts]);
    expect([fieldGoals.attempts, freeThrows.attempts?.label]).toEqual([null, "FTA"]);
    expect(categoryColumns(STANDARD_CATEGORIES)[0].attempts?.label).toBe("FGA");
  });

  it("starts a game with minutes, once", () => {
    const minutes = { ...attempts, statId: "2", displayName: "MIN" };
    expect(gameColumns(STANDARD_CATEGORIES)[0].label).toBe("MIN");
    expect(
      gameColumns([...STANDARD_CATEGORIES, minutes]).filter(({ label }) => label === "MIN")
    ).toHaveLength(1);
  });

  it("prints differences with their sign, and an unknown one as a dash", () => {
    expect([
      differenceText(8.6, { kind: "count" }),
      differenceText(-0.312, { kind: "percentage" }),
      differenceText(-0.0124, { kind: "percentage" }, 1),
      differenceText(0.256, { kind: "ratio" }),
      differenceText(-0.2, { kind: "count" }),
      differenceText(null, { kind: "count" }),
    ]).toEqual(["+9", "−31", "−1.2", "+0.26", "0", "—"]);
  });
});

describe("the week", () => {
  it("counts categories won, lost and tied, without unknown ones", () => {
    expect(scoreText(["win", "loss", "win", "tie", "unavailable"])).toBe("2–1–1");
  });

  it("marks the nights that count, those that only fit and the day waivers clear", () => {
    const [free, waits, waivers] = buildWeekRanking(3).players;
    const days = ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"];
    const kinds = (player: typeof free) => playerDays(player, days).map(({ kind }) => kind);
    expect(kinds(free)).toEqual(["counted", "none", "counted", "none", "fits"]);
    expect(kinds(waits)).toEqual(["none", "fits", "none", "counted", "none"]);
    expect(kinds(waivers)).toEqual(["counted", "clears", "counted", "none", "counted"]);
    expect(playerDaysText(free)).toBe("Counts Wed, Fri. Fits, but not counted, Sun.");
    expect(playerDaysText(waivers)).toBe("Counts Wed, Fri, Sun. Clears waivers Thu.");
  });
});

describe("saved punts", () => {
  it("keeps the league's order and drops a category the league no longer has", () => {
    expect(puntedCategories(["19", "99", "5"], STANDARD_CATEGORIES).map((c) => c.statId)).toEqual([
      "5",
      "19",
    ]);
  });
});

describe("the live games in the week's numbers", () => {
  const { score } = buildActionsReport();
  const text = (mine: number | null, theirs: number | null, opponent = score.opponent) =>
    liveGamesText({ ...score, opponent, gamesLive: { mine, theirs } });

  it("counts both teams' games in progress", () => {
    expect(text(2, 1)).toBe("Includes 3 live games");
    expect(text(0, 1)).toBe("Includes 1 live game");
    expect(text(0, 0)).toBe("No live games now");
  });

  it("says nothing when a team's games are unknown, and counts one team without an opponent", () => {
    expect(text(2, null)).toBeNull();
    expect(text(null, 1)).toBeNull();
    expect(text(2, null, null)).toBe("Includes 2 live games");
  });
});
