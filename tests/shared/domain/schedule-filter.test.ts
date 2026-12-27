import { describe, expect, it } from "vitest";
import {
  needsSchedule,
  noTeamFits,
  teamFits,
  type TeamFilter,
  type TeamSchedule,
} from "../../../shared/domain";

const ANY: TeamFilter = { nbaTeam: null, plays: [], minGamesLeft: 0 };

function schedule(tonight: boolean, tomorrow: boolean, gamesLeftThisWeek: number): TeamSchedule {
  return {
    tonight,
    tomorrow,
    backToBack: tonight && tomorrow,
    gamesLeftThisWeek,
    gamesThisWeek: gamesLeftThisWeek,
    weekDays: [],
  };
}

/** The last day of a scoring week: every team has at most one game left. */
const LAST_DAY = new Map([
  ["BOS", schedule(true, true, 1)],
  ["NYK", schedule(false, true, 0)],
]);

describe("team filter", () => {
  it("needs the schedule only for a day to play on or a games-left minimum", () => {
    expect(needsSchedule(ANY)).toBe(false);
    expect(needsSchedule({ ...ANY, nbaTeam: "BOS" })).toBe(false);
    expect(needsSchedule({ ...ANY, plays: ["tomorrow"] })).toBe(true);
    expect(needsSchedule({ ...ANY, minGamesLeft: 1 })).toBe(true);
  });

  it("asks a team to play on every day given and have enough games left", () => {
    const bos = LAST_DAY.get("BOS");
    expect(teamFits("BOS", bos, { ...ANY, plays: ["tonight", "tomorrow"], minGamesLeft: 1 })).toBe(
      true
    );
    expect(teamFits("BOS", bos, { ...ANY, plays: ["backToBack"] })).toBe(true);
    expect(teamFits("BOS", bos, { ...ANY, minGamesLeft: 2 })).toBe(false);
    expect(teamFits("BOS", bos, { ...ANY, nbaTeam: "NYK" })).toBe(false);
    expect(teamFits("PHX", undefined, { ...ANY, plays: ["tonight"] })).toBe(false);
    expect(teamFits("PHX", undefined, ANY)).toBe(true);
  });

  it("tells when no team in the schedule can fit, but not before the schedule is known", () => {
    expect(noTeamFits(LAST_DAY, { ...ANY, plays: ["tonight"], minGamesLeft: 2 })).toBe(true);
    expect(noTeamFits(LAST_DAY, { ...ANY, plays: ["tonight"], minGamesLeft: 1 })).toBe(false);
    expect(noTeamFits(LAST_DAY, { ...ANY, nbaTeam: "NYK", plays: ["tonight"] })).toBe(true);
    expect(noTeamFits(LAST_DAY, { ...ANY, nbaTeam: "PHX" })).toBe(false);
    expect(noTeamFits(new Map(), { ...ANY, minGamesLeft: 2 })).toBe(false);
  });
});
