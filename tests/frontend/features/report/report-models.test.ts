/**
 * @vitest-environment happy-dom
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  byFinding,
  checkLines,
  notPlayedText,
  playerNotes,
  reportGameText,
} from "../../../../client/src/features/report/player-findings";
import { puntedCategories, readPunts } from "../../../../client/src/features/report/punts";
import { dayNotes } from "../../../../client/src/features/report/report-day-text";
import {
  countText,
  listText,
  minutesText,
  usualMinutesText,
} from "../../../../client/src/features/report/report-text";
import {
  dropNote,
  inPlayText,
  paceCells,
  playersToWeigh,
  poolText,
} from "../../../../client/src/features/report/week-report";
import { STANDARD_CATEGORIES, EIGHT_CATEGORIES } from "../../../support/builders";
import {
  BLOWOUT,
  buildActionsReport,
  buildDropCheck,
  buildFindings,
  buildPlayersReport,
  buildReportedPlayer,
  SELL_HIGH,
  TREND_UP,
} from "../../../support/daily-report";

const notes = (options: Parameters<typeof buildReportedPlayer>[2]) =>
  playerNotes(buildReportedPlayer(1, "A", options)).map(({ tag, text }) => `${tag}. ${text}`);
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
  it("gives one sentence for each finding, with its numbers", () => {
    expect(notes({ minutes: 29, findings: { ...TREND_UP, ...SELL_HIGH } })).toEqual([
      "Minutes up. 28, 24 and 29 in the last three close games, 17.5 before that.",
      "Sell-high signal. 4 categories up over 14 days on better shooting, with the same minutes.",
    ]);
    expect(notes({ minutes: 21, findings: BLOWOUT })).toEqual([
      "Blowout. Fewer minutes in a 27-point game.",
    ]);
    expect(
      notes({
        findings: {
          foulTrouble: { result: "yes", numbers: { fouls: 5, normalMinutes: 31 } },
          roleChange: { result: "yes", numbers: { started: false, startedPrevious: true } },
          cause: { result: "verified" },
        },
      })
    ).toEqual([
      "Role change. Came off the bench, after starting the game before.",
      "Foul trouble. Fewer minutes with 5 fouls.",
    ]);
    expect(
      notes({
        findings: {
          roleChange: { result: "yes", numbers: { started: true, startedPrevious: false } },
        },
      })
    ).toEqual(["Role change. Started, after coming off the bench the game before."]);
  });

  it("says no cause was found only from 4 minutes off normal", () => {
    expect(notes({ minutes: 28 })).toEqual([]);
    expect(notes({ minutes: 27 })).toEqual(["No cause found. Fewer minutes than normal."]);
    expect(notes({ minutes: 35 })).toEqual(["No cause found. More minutes than normal."]);
    expect(notes({ minutes: null })).toEqual([]);
  });

  it("puts players with a finding first, in roster order", () => {
    const order = byFinding(buildPlayersReport().players).map(({ player }) => player.name);
    expect(order).toEqual([
      "Blake Knoll",
      "Casey Knoll",
      "Devon Knoll",
      "Emery Knoll",
      "Avery Knoll",
      "Finley Knoll",
    ]);
  });

  it("says why a player didn't play, today's injury first", () => {
    const [hurt, idle] = buildPlayersReport().notPlayed;
    expect(notPlayedText(hurt)).toBe("O · Knee");
    expect(notPlayedText(idle)).toBe("No game");
    expect(notPlayedText({ ...hurt, injury: { tag: { designation: "GTD", reason: null } } })).toBe(
      "GTD"
    );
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
      { label: "Sell high", result: "no", detail: "1 category up, 1 down in 14 days" },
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

  it("says what a trend or sell-high check still needs", () => {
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
    const sell = (last14Games: number) =>
      detail("Sell high", {
        sellHigh: { result: "not-checked", numbers: { last14Games, wellAbove: [], wellBelow: [] } },
      })?.detail;
    expect([sell(2), sell(5)]).toEqual([
      "Needs 4 games in 14 days",
      "Some of the numbers are missing",
    ]);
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

describe("the pace", () => {
  const { categoriesInPlay } = buildActionsReport();
  const inPlay = categoriesInPlay ?? {};

  it("shows each category's finish and who leads, fewer turnovers being better", () => {
    const cells = paceCells(inPlay, STANDARD_CATEGORIES);
    expect(cells.map(({ mine, theirs, result }) => [mine, theirs, result])).toEqual([
      [".471", ".486", "loss"],
      [".812", ".774", "win"],
      ["58", "49", "win"],
      ["561", "574", "loss"],
      ["214", "251", "loss"],
      ["139", "118", "win"],
      ["41", "36", "win"],
      ["22", "22", "tie"],
      ["71", "64", "loss"],
    ]);
  });

  it("shows no leader and no numbers for a category that wasn't checked", () => {
    const [cell] = paceCells(
      {
        ...inPlay,
        "5": {
          result: "not-checked",
          numbers: { mine: { atPace: 0.5 }, theirs: { atPace: null } },
        },
      },
      STANDARD_CATEGORIES
    );
    expect(cell).toMatchObject({ mine: "—", theirs: "—", result: "unavailable" });
  });

  it("writes another league's ratio to two places", () => {
    const report = buildActionsReport({ categories: [...EIGHT_CATEGORIES] });
    const checks = {
      ...report.categoriesInPlay,
      "20": {
        result: "yes" as const,
        numbers: { mine: { atPace: 1.875 }, theirs: { atPace: 2 } },
      },
    };
    expect(paceCells(checks, EIGHT_CATEGORIES).at(-1)).toMatchObject({
      mine: "1.88",
      theirs: "2.00",
      result: "loss",
    });
  });

  it("says which categories can still change", () => {
    const with_ = (result: "yes" | "no" | "not-checked") =>
      Object.fromEntries(Object.entries(inPlay).map(([id, check]) => [id, { ...check, result }]));
    expect(inPlayText(inPlay, STANDARD_CATEGORIES)).toBe(
      "8 categories are still in play. REB looks settled."
    );
    expect(inPlayText(with_("yes"), STANDARD_CATEGORIES)).toBe(
      "All 9 categories are still in play."
    );
    expect(inPlayText({ "5": inPlay["5"] }, STANDARD_CATEGORIES)).toMatch(
      /^1 category is still in play\. FT%, .* and TO weren't checked\.$/
    );
    expect(inPlayText(with_("no"), STANDARD_CATEGORIES)).toMatch(
      /^No category is known to be in play\. .* look settled\.$/
    );
  });
});

describe("players to weigh", () => {
  it("joins a player's findings and drop signal, then the drops who didn't play", () => {
    const weighed = playersToWeigh(buildPlayersReport().players, [
      buildDropCheck(11104, "Devon Knoll", { result: "yes" }),
      buildDropCheck(11108, "Harper Knoll", { result: "yes" }),
      buildDropCheck(11101, "Avery Knoll"),
    ]);
    expect(
      weighed.map(({ name, notes: found, hasDetails }) => [
        name,
        found.map(({ tag }) => tag),
        hasDetails,
      ])
    ).toEqual([
      ["Blake Knoll", ["Minutes up"], true],
      ["Devon Knoll", ["Sell-high signal", "Drop signal"], true],
      ["Harper Knoll", ["Drop signal"], false],
    ]);
  });

  const unchecked = (last14Games: number, poolComplete = true) =>
    buildDropCheck(1, "A", {
      result: "not-checked",
      numbers: { injury: null, last14Games, betterFreeAgents: 0, poolComplete },
    });

  it("says so, and why, when there is no drop signal", () => {
    expect(dropNote([buildDropCheck(1, "A")])).toEqual({
      tag: "No one to drop",
      text: "Fewer than 5 free agents rate better than any of your players.",
    });
    const hurt = buildDropCheck(2, "B", {
      numbers: { injury: "O", last14Games: 5, betterFreeAgents: 12, poolComplete: true },
    });
    expect(dropNote([hurt])?.text).toContain("your healthy players");
    expect(dropNote([buildDropCheck(1, "A", { result: "yes" })])).toBeNull();
  });

  it("never reads an unchecked player as no signal", () => {
    expect(dropNote([unchecked(2), buildDropCheck(2, "B")])).toEqual({
      tag: "Drops not fully checked",
      text: "1 player has under 4 games in 14 days. None of the others stands out.",
    });
    expect(dropNote([unchecked(6)])?.text).toBe(
      "1 player couldn't be compared, because some numbers are missing."
    );
    expect(dropNote([unchecked(6, false), unchecked(6, false)])?.text).toBe(
      "2 players couldn't be compared, because Yahoo stopped partway through the player list."
    );
  });
});

describe("the pool", () => {
  it("says how many were read and left out, by reason", () => {
    const { streamingPickups, longTermHolds } = buildActionsReport();
    expect(poolText(312, streamingPickups)).toBe(
      "312 available players read. Left out: 41 with under 4 games, 23 who are out and 58 without a game that fits an open slot."
    );
    expect(
      poolText(312, {
        ...longTermHolds,
        leftOut: { tooFewGames: 0 },
        playersUnranked: { "stats-missing": 2 },
      })
    ).toBe("312 available players read. Left out: 2 who couldn't be rated.");
    expect(poolText(1, { ...longTermHolds, leftOut: { tooFewGames: 0 } })).toBe(
      "1 available player read."
    );
  });
});

describe("saved punts", () => {
  beforeEach(() => localStorage.clear());

  it("tells never chosen from no punts, and ignores what it can't read", () => {
    expect(readPunts("466.l.1")).toBeNull();
    localStorage.setItem("report-punts:466.l.1", "[]");
    expect(readPunts("466.l.1")).toEqual([]);
    localStorage.setItem("report-punts:466.l.1", "not json");
    expect(readPunts("466.l.1")).toBeNull();
    localStorage.setItem("report-punts:466.l.1", '{"a":1}');
    expect(readPunts("466.l.1")).toBeNull();
  });

  it("keeps the league's order and drops a category the league no longer has", () => {
    expect(puntedCategories(["19", "99", "5"], STANDARD_CATEGORIES).map((c) => c.statId)).toEqual([
      "5",
      "19",
    ]);
  });
});
