/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from "vitest";
import {
  checkLines,
  playerFacts,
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
import { teamNight } from "../../../../client/src/features/report/last-night";
import { inPlayText, poolText } from "../../../../client/src/features/report/week-report";
import { STANDARD_CATEGORIES } from "../../../support/builders";
import {
  BLOWOUT,
  buildActionsReport,
  buildFindings,
  buildPlayersReport,
  buildReportedPlayer,
  SELL_HIGH,
  TREND_UP,
} from "../../../support/daily-report";

const facts = (options: Parameters<typeof buildReportedPlayer>[2]) =>
  playerFacts(buildReportedPlayer(1, "A", options), STANDARD_CATEGORIES);
const tags = (options: Parameters<typeof buildReportedPlayer>[2]) =>
  facts(options).map(({ label }) => label);
const detail = (label: string, findings: Parameters<typeof buildFindings>[0]) =>
  checkLines(buildReportedPlayer(1, "A", { findings }), STANDARD_CATEGORIES).find(
    (line) => line.label === label
  );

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
  it("names each cause, then the trends", () => {
    expect(tags({ minutes: 29, findings: { ...TREND_UP, ...SELL_HIGH } })).toEqual([
      "Minutes up",
      "Hot shooting",
    ]);
    expect(tags({ minutes: 21, findings: { ...TREND_UP, ...BLOWOUT } })).toEqual([
      "Blowout · Minutes up",
    ]);
    const role = (started: boolean) => ({
      result: "yes" as const,
      numbers: { started, startedPrevious: !started },
    });
    expect(
      tags({
        findings: {
          foulTrouble: { result: "yes", numbers: { fouls: 5, normalMinutes: 31 } },
          roleChange: role(false),
          cause: { result: "verified" },
        },
      })
    ).toEqual(["Now off the bench · 5 fouls"]);
    expect(tags({ findings: { roleChange: role(true) } })).toEqual(["Now starting"]);
  });

  it("puts the game's furthest stats first, two at most, with what is normal", () => {
    expect(facts({ game: [0.15, 0.75, 7, 41, 6, 4, 1, 4, 2], findings: SELL_HIGH })).toEqual([
      { label: "4 BLK", detail: "normally 0.6", tone: "better" },
      { label: "7 3PM", detail: "normally 1.8", tone: "better" },
      { label: "Hot shooting", detail: "FG%, 3PM and PTS up over 14 days", tone: null },
    ]);
    expect(facts({ game: [0.15, 0.75, 2, 18, 6, 4, 1, 1, 2] })).toEqual([
      { label: "3/20 FG", detail: "normally .472", tone: "worse" },
    ]);
  });

  it("gives playing time its minutes, without a normal the player doesn't have", () => {
    expect(facts({ minutes: 21, findings: BLOWOUT })).toEqual([
      { label: "Blowout", detail: "21 min, normally 32", tone: null },
    ]);
    const blowout = { result: "yes" as const, numbers: { margin: 27, normalMinutes: null } };
    expect(facts({ minutes: null, findings: { blowout } })).toEqual([
      { label: "Blowout", detail: "— min", tone: null },
    ]);
  });

  it("says no cause was found only from 4 minutes off normal", () => {
    expect(tags({ minutes: 28 })).toEqual([]);
    expect(tags({ minutes: 27 })).toEqual(["No cause found"]);
    expect(tags({ minutes: 35, findings: SELL_HIGH })).toEqual(["No cause found", "Hot shooting"]);
    expect(tags({ minutes: null })).toEqual([]);
    expect(tags({ minutes: 20, findings: { cause: { result: "verified" } } })).toEqual([]);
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
    expect(checkLines(buildReportedPlayer(1, "A"), STANDARD_CATEGORIES)).toEqual([
      { label: "Stat night", result: "no", detail: "No stat far from the season average" },
      { label: "Blowout", result: "no", detail: "6-point game" },
      { label: "Foul trouble", result: "no", detail: "2 fouls" },
      { label: "Role change", result: "no", detail: "Started both this game and the last" },
      { label: "Minutes trend", result: "no", detail: "31, 30, 33 min; 31.5 before" },
      { label: "Hot shooting", result: "no", detail: "1 category up, 1 down in 14 days" },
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
    const sell = (last14Games: number) =>
      detail("Hot shooting", {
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

describe("a team's last day", () => {
  it("lists who stands out in roster order, who missed a game, and counts the rest", () => {
    const { noted, missed, rest } = teamNight(buildPlayersReport());
    expect(noted.map(({ player }) => player.name)).toEqual([
      "Blake Knoll",
      "Casey Knoll",
      "Devon Knoll",
      "Emery Knoll",
      "Finley Knoll",
    ]);
    // A player without a game isn't listed.
    expect(missed.map(({ name }) => name)).toEqual(["Gray Knoll"]);
    expect(rest).toBe("2 others played, with nothing unusual.");
  });

  it("never counts an unchecked player as nothing unusual, or an unknown one as idle", () => {
    const [idle] = buildPlayersReport().notPlayed.slice(1);
    const unchecked = buildReportedPlayer(1, "A", {
      findings: {
        blowout: { result: "not-checked", numbers: { margin: 25, normalMinutes: null } },
      },
    });
    const report = buildPlayersReport({
      players: [unchecked, buildReportedPlayer(2, "B")],
      notPlayed: [{ ...idle, reason: "unavailable" }],
    });
    expect(teamNight(report).rest).toBe(
      "1 player played, with nothing unusual. 1 player played but couldn't be fully checked. Yahoo doesn't say whether 1 player played."
    );
    expect(teamNight(buildPlayersReport({ players: [], notPlayed: [idle] })).rest).toBeNull();
  });

  it("counts a player whose stats can't be compared as not fully checked", () => {
    const player = buildReportedPlayer(1, "A");
    const noSeason = {
      ...player,
      form: { ...player.form, season: { ...player.form.season, averages: {} } },
    };
    expect(teamNight(buildPlayersReport({ players: [noSeason], notPlayed: [] })).rest).toBe(
      "1 player played but couldn't be fully checked."
    );
    expect(checkLines(noSeason, STANDARD_CATEGORIES)[0]).toEqual({
      label: "Stat night",
      result: "not-checked",
      detail: "Some of the numbers are missing",
    });
  });
});

describe("the week", () => {
  const { categoriesInPlay } = buildActionsReport();
  const inPlay = categoriesInPlay ?? {};

  it("says which categories can still change", () => {
    const with_ = (result: "yes" | "no") =>
      Object.fromEntries(Object.keys(inPlay).map((id) => [id, { result }]));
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

describe("the pool", () => {
  it("says how many were read and left out, by reason", () => {
    const { availableThisWeek, availableThisSeason } = buildActionsReport();
    expect(poolText(312, availableThisWeek)).toBe(
      "312 available players read. Left out: 41 with under 4 games, 23 who are out and 58 without a game that fits an open slot."
    );
    expect(
      poolText(312, {
        ...availableThisSeason,
        leftOut: { tooFewGames: 0 },
        playersUnranked: { "stats-missing": 2 },
      })
    ).toBe("312 available players read. Left out: 2 who couldn't be rated.");
    expect(poolText(1, { ...availableThisSeason, leftOut: { tooFewGames: 0 } })).toBe(
      "1 available player read."
    );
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
