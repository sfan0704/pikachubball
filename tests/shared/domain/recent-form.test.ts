import { describe, expect, it } from "vitest";
import {
  lastDays,
  lineOf,
  measured,
  missing,
  missingLine,
  minutesPerGame,
  statOf,
  totalsFromGames,
  type LoggedGame,
} from "../../../shared/domain";

const FINAL = { kind: "final" } as const;

const played = (date: string, minutes: number, points: number): LoggedGame => ({
  date,
  state: FINAL,
  line: lineOf({ "2": measured(minutes), "12": measured(points) }),
});

describe("lastDays", () => {
  it("ends yesterday and reaches back the number of days, like Yahoo's last 7 and last 30", () => {
    expect(lastDays("2026-11-11", 14)).toEqual({ from: "2026-10-28", to: "2026-11-10" });
    expect(lastDays("2026-03-01", 7)).toEqual({ from: "2026-02-22", to: "2026-02-28" });
  });
});

describe("totalsFromGames", () => {
  const range = { from: "2026-10-28", to: "2026-11-10" };

  it("sums only the games played inside the dates; sat-out games aren't games played", () => {
    const totals = totalsFromGames(
      [
        played("2026-10-27", 40, 50),
        played("2026-10-28", 30.5, 20),
        { date: "2026-11-01", state: FINAL, line: missingLine("didNotPlay") },
        played("2026-11-10", 25, 10),
        played("2026-11-11", 36, 30),
      ],
      range
    );
    expect(totals.gamesPlayed).toBe(2);
    expect(statOf(totals.line, "2")).toEqual(measured(55.5));
    expect(statOf(totals.line, "12")).toEqual(measured(30));
  });

  it("leaves out a game of the dates that is still live", () => {
    const live = { ...played("2026-11-10", 8, 5), state: { kind: "live" } } as const;
    const totals = totalsFromGames([played("2026-11-09", 30, 20), live], range);
    expect(totals.gamesPlayed).toBe(1);
    expect(statOf(totals.line, "12")).toEqual(measured(20));
  });

  it("is did-not-play, never zeros, when no game in the dates was played", () => {
    const totals = totalsFromGames(
      [
        { date: "2026-11-01", state: FINAL, line: missingLine("didNotPlay") },
        played("2026-11-11", 30, 9),
      ],
      range
    );
    expect(totals).toEqual({ gamesPlayed: 0, line: missingLine("didNotPlay") });
  });

  it("makes a stat unknown when one played game lacks it", () => {
    const totals = totalsFromGames(
      [
        played("2026-11-01", 30, 9),
        { date: "2026-11-02", state: FINAL, line: lineOf({ "2": measured(20) }) },
      ],
      range
    );
    expect(statOf(totals.line, "12")).toEqual(missing("unavailable"));
    expect(statOf(totals.line, "2")).toEqual(measured(50));
  });
});

describe("minutesPerGame", () => {
  it("divides minutes by games played", () => {
    expect(minutesPerGame({ gamesPlayed: 4, line: lineOf({ "2": measured(130) }) })).toBe(32.5);
  });

  it("is null with no games or unknown minutes", () => {
    expect(minutesPerGame({ gamesPlayed: 0, line: missingLine("didNotPlay") })).toBeNull();
    expect(minutesPerGame({ gamesPlayed: 3, line: lineOf({ "12": measured(60) }) })).toBeNull();
  });
});
