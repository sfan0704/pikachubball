import { describe, expect, it } from "vitest";
import { slateDateOf, type TeamGameDates } from "../../../shared/domain";

// 2026-12-02 01:00 UTC is the evening of 2026-12-01 in US Eastern.
const EVENING_DEC_1 = Date.parse("2026-12-02T01:00:00Z");

const SCHEDULE: readonly TeamGameDates[] = [
  {
    nbaTeam: "BOS",
    games: [
      { date: "2026-12-01", opponent: "CHA" },
      { date: "2026-12-02", opponent: "MIA" },
    ],
  },
  {
    nbaTeam: "NYK",
    games: [
      { date: "2026-12-01", opponent: "PHI" },
      { date: "2026-12-03", opponent: "PHI" },
    ],
  },
  { nbaTeam: "MIA", games: [{ date: "2026-12-02", opponent: "BOS" }] },
];

describe("slate date of a projections file", () => {
  it("dates the file by its games, from either team's side", () => {
    expect(
      slateDateOf(
        EVENING_DEC_1,
        [
          { team: "CHA", opponent: "BOS" },
          { team: "PHI", opponent: "NYK" },
          { team: "BOS", opponent: "CHA" },
        ],
        SCHEDULE
      )
    ).toEqual({ date: "2026-12-01" });
  });

  it("finds tomorrow's slate fetched the evening before, not the fetch date", () => {
    expect(slateDateOf(EVENING_DEC_1, [{ team: "MIA", opponent: "BOS" }], SCHEDULE)).toEqual({
      date: "2026-12-02",
    });
  });

  it("finds last night's slate still up after midnight", () => {
    const afterMidnight = Date.parse("2026-12-02T05:30:00Z");
    expect(slateDateOf(afterMidnight, [{ team: "BOS", opponent: "CHA" }], SCHEDULE)).toEqual({
      date: "2026-12-01",
    });
  });

  it("ignores a pairing of teams the schedule doesn't list", () => {
    expect(
      slateDateOf(
        EVENING_DEC_1,
        [
          { team: "BOS", opponent: "CHA" },
          { team: "UTA", opponent: "SAS" },
        ],
        SCHEDULE
      )
    ).toEqual({ date: "2026-12-01" });
  });

  it("is ambiguous when the same pairings fall on two nearby dates", () => {
    const evening = Date.parse("2026-12-03T01:00:00Z");
    expect(slateDateOf(evening, [{ team: "PHI", opponent: "NYK" }], SCHEDULE)).toEqual({
      date: null,
      reason: "ambiguous",
    });
  });

  it("has no date when a nearby date lacks one of the file's games", () => {
    expect(
      slateDateOf(
        EVENING_DEC_1,
        [
          { team: "BOS", opponent: "CHA" },
          { team: "NYK", opponent: "MIA" },
        ],
        SCHEDULE
      )
    ).toEqual({ date: null, reason: "no-match" });
  });

  it("has no date for games more than a day from the fetch", () => {
    const weekLater = Date.parse("2026-12-09T01:00:00Z");
    expect(slateDateOf(weekLater, [{ team: "BOS", opponent: "CHA" }], SCHEDULE)).toEqual({
      date: null,
      reason: "no-match",
    });
  });

  it("has no date when no team is on the schedule or the file is empty", () => {
    expect(slateDateOf(EVENING_DEC_1, [{ team: "UTA", opponent: "SAS" }], SCHEDULE)).toEqual({
      date: null,
      reason: "no-match",
    });
    expect(slateDateOf(EVENING_DEC_1, [], SCHEDULE)).toEqual({ date: null, reason: "no-games" });
  });
});
