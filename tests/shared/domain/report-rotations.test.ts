import { describe, expect, it } from "vitest";
import {
  latestGameDate,
  measured,
  missingLine,
  REPORT_CUTOFFS as CUT,
  rotationFindings,
  rotationOn,
  teammateOutCheck,
  type RotationPlayer,
  type StartedOn,
} from "../../../shared/domain";
import { decemberGames, finalGame } from "../../support/report-games";

const player = (
  playerKey: string,
  log: RotationPlayer["log"],
  positions = ["SF", "PF"]
): RotationPlayer => ({ playerKey, positions, log });

/** The last of six December games; the trend is Dec 4 to 6 and the game before it Dec 3. */
const LATEST = "2026-12-06";
const WINDOW = { dates: ["2026-12-04", "2026-12-05", LATEST], before: "2026-12-03" };

const riser = player("riser", decemberGames(20, 20, 20, 28, 30, 27));
const regularOut = (minutes = 30, positions = ["PF", "C"]) =>
  player("regular", decemberGames(minutes, minutes, minutes, null, null, null), positions);

const neverStarted: StartedOn = () => measured(false);

describe("teammateOutCheck", () => {
  const check = (...team: RotationPlayer[]) => teammateOutCheck(riser, [riser, ...team], WINDOW);

  it("names a regular at a shared position who played before the games and missed them all", () => {
    expect(check(regularOut(CUT.regularMinutes))).toEqual({
      result: "yes",
      numbers: {
        outOn: WINDOW.dates,
        playedOn: WINDOW.before,
        teammates: [{ playerKey: "regular", normalMinutes: CUT.regularMinutes }],
      },
    });
  });

  it("is a measured no for a reserve, another position, a newcomer or an old absence", () => {
    expect(check(regularOut(CUT.regularMinutes - 0.5)).result).toBe("no");
    expect(check(regularOut(30, ["PG"])).result).toBe("no");
    expect(check(player("new", decemberGames(null, 30, 30, null, null, null))).result).toBe("no");
    expect(check(player("long", decemberGames(30, 30, null, null, null, null))).result).toBe("no");
    expect(check().result).toBe("no");
  });

  it("is a no when the regular played in one of the games", () => {
    expect(check(player("back", decemberGames(30, 30, 30, null, null, 30))).result).toBe("no");
  });

  it("counts a teammate with no game on a date as out", () => {
    expect(check(player("gone", decemberGames(30, 30, 30))).result).toBe("yes");
  });

  it("is not checked when a regular's line is unknown, unless another regular was out", () => {
    const unknown = player("unknown", [
      ...decemberGames(30, 30, 30, null, null),
      { ...finalGame(LATEST, 30), line: missingLine("unavailable") },
    ]);

    expect(check(unknown).result).toBe("not-checked");
    expect(check(unknown, regularOut()).result).toBe("yes");
  });
});

describe("rotationFindings", () => {
  const find = (
    subject: RotationPlayer,
    startedOn: StartedOn = neverStarted,
    team: RotationPlayer[] = []
  ) => rotationFindings(subject, [subject, ...team], LATEST, startedOn);

  it("checks the teammates behind a rise over the trend's own games", () => {
    const findings = find(riser, neverStarted, [regularOut()]);

    expect(findings.minutesTrend).toMatchObject({ result: "yes", numbers: { direction: "up" } });
    expect(findings.risingTeammateOut).toMatchObject({
      result: "yes",
      numbers: { outOn: WINDOW.dates, playedOn: WINDOW.before },
    });
    expect(findings.startingTeammateOut).toBeNull();
  });

  it("checks no teammates behind a fall, which absences don't explain", () => {
    const faller = player("faller", decemberGames(30, 30, 30, 20, 20, 20));
    const findings = find(faller, neverStarted, [regularOut()]);

    expect(findings.minutesTrend.numbers.direction).toBe("down");
    expect(findings.risingTeammateOut).toBeNull();
  });

  it("gives a role change both games' minutes, and who was out for a move into the starting five", () => {
    const starter = player("starter", decemberGames(20, 20, 20, 20, null, 31));
    const out = player("regular", decemberGames(30, 30, 30, 30, null, null));
    const findings = find(starter, (_key, date) => measured(date === LATEST), [out]);

    expect(findings.roleChange).toEqual({
      result: "yes",
      numbers: {
        started: true,
        startedPrevious: false,
        date: LATEST,
        minutes: 31,
        previousDate: "2026-12-04",
        previousMinutes: 20,
      },
    });
    expect(findings.startingTeammateOut).toMatchObject({
      result: "yes",
      numbers: { outOn: [LATEST], playedOn: "2026-12-04" },
    });
  });

  it("checks no teammates behind a move to the bench", () => {
    const findings = find(riser, (_key, date) => measured(date !== LATEST), [regularOut()]);

    expect(findings.roleChange.result).toBe("yes");
    expect(findings.startingTeammateOut).toBeNull();
  });

  it("leaves the role change unchecked without a start or a previous game", () => {
    expect(find(riser, () => null).roleChange.result).toBe("not-checked");
    expect(find(player("debut", [finalGame(LATEST, 12)])).roleChange).toMatchObject({
      result: "not-checked",
      numbers: { startedPrevious: null, previousDate: null, previousMinutes: null },
    });
  });
});

describe("a team's latest game", () => {
  const scheduled = {
    ...finalGame("2026-12-07", null),
    state: { kind: "scheduled" as const, tipOff: "2026-12-08T00:00:00.000Z" },
  };

  it("is the last finished one up to the date, from any player's log", () => {
    const team = [player("a", decemberGames(20, 20)), player("b", [...riser.log, scheduled])];

    expect(latestGameDate(team, "2026-12-31")).toBe(LATEST);
    expect(latestGameDate(team, "2026-12-04")).toBe("2026-12-04");
    expect(latestGameDate([], LATEST)).toBeNull();
  });

  it("has a rotation of those who played, or whose line is unknown", () => {
    const unknown = player("unknown", [
      { ...finalGame(LATEST, 30), line: missingLine("unavailable") },
    ]);

    expect(rotationOn([riser, regularOut(), unknown], LATEST)).toEqual([riser, unknown]);
  });
});
