import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLeagueRules } from "../../../../server/fantasy/league-rules";
import { YahooResponseError } from "../../../../server/fantasy/yahoo-shapes";
import { nbaSlotFits, nbaSlotKind } from "../../../../server/fantasy/yahoo/nba-roster-slots";

const FETCHED_AT = "2025-12-11T18:00:00.000Z";

type Json = Record<string, unknown>;

function fixture(name: string) {
  return JSON.parse(readFileSync(`tests/backend/fixtures/yahoo/${name}.json`, "utf8"));
}

/** The recorded response's settings object, to change one setting in a test. */
function settingsOf(response: { fantasy_content: { league: Json[] } }): Json {
  const section = response.fantasy_content.league.find((part) => "settings" in part);
  return (section?.settings as Json[])[0] as Json;
}

describe("league rules from the season standings response", () => {
  const rules = parseLeagueRules(fixture("league-season"), FETCHED_AT);

  it("reads the league's settings", () => {
    expect(rules).toMatchObject({
      leagueKey: "466.l.100000",
      seasonAddCap: 77,
      weeklyAddCap: 4,
      waivers: { type: "FR", days: 1, usesFaab: true },
      tradeDeadline: "2026-03-05",
      tradeReview: { by: "vote", days: 2 },
      playoffStartWeek: 20,
      playoffTeams: 8,
      draftType: "auction",
      fetchedAt: FETCHED_AT,
    });
    expect(rules.categories.map((category) => category.displayName)).toContain("FG%");
  });

  it("knows an add counts the same day only from Yahoo's intraday deadline", () => {
    const withDeadline = (code?: string) => {
      const response = fixture("league-season");
      response.fantasy_content.league[0].weekly_deadline = code;
      return parseLeagueRules(response, FETCHED_AT).addsCountSameDay;
    };
    expect(withDeadline("intraday")).toBe(true);
    expect(withDeadline("")).toBeNull();
    expect(withDeadline()).toBeNull();
  });

  it("lists the roster slots in order, with what fits each and what it is for", () => {
    expect(rules.rosterSlots.map((slot) => `${slot.position}x${slot.count}`)).toEqual([
      "PGx1",
      "SGx1",
      "Gx1",
      "SFx1",
      "PFx1",
      "Fx1",
      "Cx2",
      "Utilx2",
      "BNx3",
      "ILx1",
      "IL+x1",
    ]);
    const slot = (position: string) => rules.rosterSlots.find((s) => s.position === position);
    expect(slot("G")).toMatchObject({ kind: "starting", fits: ["PG", "SG"] });
    expect(slot("Util")).toMatchObject({ kind: "starting", fits: ["PG", "SG", "SF", "PF", "C"] });
    expect(slot("BN")).toMatchObject({ kind: "bench" });
    expect(slot("IL+")).toMatchObject({ kind: "injured" });
  });

  it("reads every team's adds, trades, waiver priority and FAAB", () => {
    expect(rules.teams).toHaveLength(14);
    expect(rules.teams[0]).toEqual({
      teamKey: "466.l.100000.t.11",
      teamName: "Team 11",
      addsThisWeek: { week: 8, used: 2 },
      addsThisSeason: 30,
      tradesThisSeason: 0,
      waiverPriority: 3,
      faabLeft: 100,
    });
  });

  it("reads a preseason league's own slots, FC included", () => {
    const newest = parseLeagueRules(fixture("captured/newest-league-season"), FETCHED_AT);
    expect(newest.seasonAddCap).toBe(65);
    expect(newest.rosterSlots.find((slot) => slot.position === "FC")).toMatchObject({
      kind: "starting",
      fits: ["SF", "PF", "C"],
    });
    expect(newest.teams[0]).toMatchObject({ addsThisWeek: { week: 1, used: 0 }, faabLeft: 86 });
  });

  it("gives null for each setting Yahoo leaves out, never a default", () => {
    const response = fixture("league-season");
    const settings = settingsOf(response);
    for (const key of [
      "max_adds",
      "max_weekly_adds",
      "waiver_type",
      "waiver_time",
      "uses_faab",
      "trade_end_date",
      "trade_ratify_type",
      "trade_reject_time",
      "playoff_start_week",
      "num_playoff_teams",
      "is_auction_draft",
    ]) {
      delete settings[key];
    }
    const missing = parseLeagueRules(response, FETCHED_AT);

    expect(missing).toMatchObject({
      seasonAddCap: null,
      weeklyAddCap: null,
      waivers: { type: null, days: null, usesFaab: null },
      tradeDeadline: null,
      tradeReview: { by: null, days: null },
      playoffStartWeek: null,
      playoffTeams: null,
      draftType: null,
    });
    expect(missing.teams[0]?.faabLeft).toBe(100);
  });

  it("drops FAAB without a budget league, playoffs without playoffs, and tells a snake draft", () => {
    const response = fixture("league-season");
    Object.assign(settingsOf(response), {
      uses_faab: "0",
      uses_playoff: "0",
      is_auction_draft: "0",
    });
    const other = parseLeagueRules(response, FETCHED_AT);

    expect(other).toMatchObject({ playoffStartWeek: null, playoffTeams: null, draftType: "snake" });
    expect(other.teams.every((team) => team.faabLeft === null)).toBe(true);
  });

  it("tells a commissioner's review, no review, and a review code it doesn't know", () => {
    const reviewer = (code: string) => {
      const response = fixture("league-season");
      settingsOf(response).trade_ratify_type = code;
      return parseLeagueRules(response, FETCHED_AT).tradeReview.by;
    };

    expect([reviewer("commish"), reviewer("none"), reviewer("panel")]).toEqual([
      "commissioner",
      "none",
      null,
    ]);
  });

  it("refuses roster slots it can't read", () => {
    const response = fixture("league-season");
    settingsOf(response).roster_positions = [{ roster_position: { position: "PG" } }];

    expect(() => parseLeagueRules(response, FETCHED_AT)).toThrow(YahooResponseError);
  });
});

describe("Yahoo NBA roster slots", () => {
  it("knows only the slots it lists", () => {
    expect(nbaSlotFits("F")).toEqual(["SF", "PF"]);
    expect(nbaSlotFits("X")).toBeNull();
    expect(nbaSlotKind("NA", false)).toBe("not-active");
    expect(nbaSlotKind("X", false)).toBeNull();
    expect(nbaSlotKind("X", true)).toBe("starting");
  });
});
