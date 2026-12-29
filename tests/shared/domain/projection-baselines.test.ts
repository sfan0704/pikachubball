import { describe, expect, it } from "vitest";
import {
  baselinesBefore,
  lineOf,
  measured,
  missing,
  missingLine,
  statOf,
  type LoggedGame,
  type PeriodTotals,
} from "../../../shared/domain";

const game = (date: string, points: number, kind: "final" | "live" = "final"): LoggedGame => ({
  date,
  state: { kind },
  line: lineOf({ "2": measured(30), "12": measured(points) }),
});

const satOut = (date: string): LoggedGame => ({
  date,
  state: { kind: "final" },
  line: missingLine("didNotPlay"),
});

const season = (gamesPlayed: number, minutes: number, points: number): PeriodTotals => ({
  gamesPlayed,
  line: lineOf({ "2": measured(minutes), "12": measured(points) }),
});

const pointsOf = (totals: PeriodTotals | null) => (totals ? statOf(totals.line, "12") : null);

describe("baselinesBefore", () => {
  // Ten games played before the log starts (100 points), then the five below.
  const log = [
    game("2026-12-01", 10),
    satOut("2026-12-02"),
    game("2026-12-03", 20),
    game("2026-12-05", 30),
    game("2026-12-07", 40),
    game("2026-12-09", 50, "live"),
  ];
  const now = season(15, 450, 250);

  it("takes the games since the date off the season totals, so only earlier games count", () => {
    const { seasonToDate } = baselinesBefore(log, now, "2026-12-05");
    // 250 − (30 + 40 + 50 live) = 130 over 15 − 3 = 12 games.
    expect(seasonToDate).toEqual(season(12, 360, 130));
  });

  it("averages the log's finished games before the date for the short baseline", () => {
    const { recent } = baselinesBefore(log, now, "2026-12-05");
    expect(recent?.gamesPlayed).toBe(2);
    expect(pointsOf(recent)).toEqual(measured(30));
  });

  it("keeps only the last 10 games played", () => {
    const long = Array.from({ length: 12 }, (_, index) =>
      game(`2026-11-${String(index + 10).padStart(2, "0")}`, index)
    );
    const { recent } = baselinesBefore(long, null, "2026-12-01");
    expect(recent?.gamesPlayed).toBe(10);
    // Games 2..11.
    expect(pointsOf(recent)).toEqual(measured(65));
  });

  it("has no baselines before a player's first game", () => {
    expect(baselinesBefore([game("2026-12-01", 10)], season(1, 30, 10), "2026-12-01")).toEqual({
      seasonToDate: null,
      recent: null,
    });
  });

  it("has no season baseline without Yahoo's season totals", () => {
    expect(baselinesBefore(log, null, "2026-12-05").seasonToDate).toBeNull();
  });

  it("gives up on the season baseline when the two reads disagree", () => {
    expect(baselinesBefore(log, season(15, 450, 50), "2026-12-05").seasonToDate).toBeNull();
  });

  it("tolerates Yahoo's whole-number season minutes against the log's seconds", () => {
    const seconds = [{ ...game("2026-12-05", 10), line: lineOf({ "2": measured(30.4) }) }];
    const { seasonToDate } = baselinesBefore(seconds, season(2, 30, 20), "2026-12-05");
    expect(seasonToDate && statOf(seasonToDate.line, "2")).toEqual(measured(0));
  });

  it("leaves a season stat the log doesn't measure unknown, never unchanged", () => {
    const totals = { gamesPlayed: 15, line: lineOf({ "12": measured(250), "13": measured(9) }) };
    const { seasonToDate } = baselinesBefore(log, totals, "2026-12-05");
    expect(seasonToDate && statOf(seasonToDate.line, "13")).toEqual(missing("unavailable"));
  });
});
