import { describe, expect, it } from "vitest";
import {
  blowoutCheck,
  findCause,
  foulTroubleCheck,
  measured,
  minutesTrendCheck,
  missing,
  missingLine,
  normalMinutes,
  previousGame,
  REPORT_CUTOFFS as CUT,
  roleChangeCauseCheck,
  roleChangeCheck,
  type ReportGame,
} from "../../../shared/domain";
import { decemberGames as closeGames, finalGame as final } from "../../support/report-games";

const unknownLine = (date: string): ReportGame => ({
  ...final(date, 30),
  line: missingLine("unavailable"),
});

const DATE = "2026-12-29";
const NORMAL_30 = { median: 30, games: 10 };
const fouls = (count: number) => ({ fouls: measured(count), fouledOut: measured(count >= 6) });

describe("normalMinutes", () => {
  it("is the median of the earlier close games, without blowouts and games sat out", () => {
    const log = [
      ...closeGames(28, 30, 35),
      final("2026-12-05", 12, CUT.blowoutMargin),
      final("2026-12-06", null),
      final(DATE, 10),
    ];

    expect(normalMinutes(log, DATE)).toEqual({ median: 30, games: 3 });
  });

  it("uses only the most recent games up to the cut-off", () => {
    const old = Array.from({ length: 4 }, () => 10);
    const recent = Array.from({ length: CUT.normalMinutesGames }, () => 30);

    expect(normalMinutes(closeGames(...old, ...recent), DATE)).toEqual({
      median: 30,
      games: CUT.normalMinutesGames,
    });
  });

  it("is unknown with one game fewer than it needs, or when a game's minutes are unknown", () => {
    const enough = closeGames(...Array.from({ length: CUT.normalMinutesMinGames }, () => 30));

    expect(normalMinutes(enough, DATE).median).toBe(30);
    expect(normalMinutes(enough.slice(1), DATE).median).toBeNull();
    expect(normalMinutes([...enough, unknownLine("2026-12-20")], DATE).median).toBeNull();
  });
});

describe("blowoutCheck", () => {
  it("is yes from the margin cut-off, won or lost, and no one point under it", () => {
    const at = (margin: number) => blowoutCheck(final(DATE, 20, margin), NORMAL_30).result;

    expect(at(CUT.blowoutMargin)).toBe("yes");
    expect(at(-CUT.blowoutMargin)).toBe("yes");
    expect(at(CUT.blowoutMargin - 1)).toBe("no");
  });

  it("needs minutes short of normal by the cut-off, whatever the margin", () => {
    const at = (short: number) => blowoutCheck(final(DATE, 30 - short, 40), NORMAL_30).result;

    expect(at(CUT.shortMinutes)).toBe("yes");
    expect(at(CUT.shortMinutes - 0.1)).toBe("no");
    expect(at(-5)).toBe("no");
  });

  it("is not checked when the normal is unknown, the player sat out or the game isn't final", () => {
    const live: ReportGame = {
      ...final(DATE, 20),
      state: { kind: "live", tipOff: "", progress: { kind: "text", text: "Halftime" } },
    };

    expect(blowoutCheck(final(DATE, 20, 40), { median: null, games: 1 })).toEqual({
      result: "not-checked",
      numbers: { margin: 40, minutes: 20, normalMinutes: null, normalGames: 1 },
    });
    expect(blowoutCheck(final(DATE, null, 40), NORMAL_30).result).toBe("not-checked");
    expect(blowoutCheck(live, NORMAL_30).result).toBe("not-checked");
  });
});

describe("foulTroubleCheck", () => {
  const game = final(DATE, 20);

  it("is yes from the foul cut-off and no one foul under it", () => {
    expect(foulTroubleCheck(game, NORMAL_30, fouls(CUT.foulTroubleFouls)).result).toBe("yes");
    expect(foulTroubleCheck(game, NORMAL_30, fouls(CUT.foulTroubleFouls - 1)).result).toBe("no");
  });

  it("needs minutes short of normal by the cut-off", () => {
    const at = (short: number) =>
      foulTroubleCheck(final(DATE, 30 - short), NORMAL_30, fouls(6)).result;

    expect(at(CUT.shortMinutes)).toBe("yes");
    expect(at(CUT.shortMinutes - 0.1)).toBe("no");
  });

  it("is not checked when the fouls are unknown, and says what it does know", () => {
    const unknown = { fouls: missing("unavailable"), fouledOut: missing("unavailable") };

    expect(foulTroubleCheck(game, NORMAL_30, unknown)).toEqual({
      result: "not-checked",
      numbers: { fouls: null, fouledOut: null, minutes: 20, normalMinutes: 30, normalGames: 10 },
    });
  });
});

describe("roleChangeCheck", () => {
  it("is yes for a move to the bench or into the lineup, no for the same role", () => {
    expect(roleChangeCheck(measured(true), measured(false)).result).toBe("yes");
    expect(roleChangeCheck(measured(false), measured(true))).toEqual({
      result: "yes",
      numbers: { started: false, startedPrevious: true },
    });
    expect(roleChangeCheck(measured(true), measured(true)).result).toBe("no");
  });

  it("is not checked when either start is unknown or there is no previous game", () => {
    expect(roleChangeCheck(measured(true), null).result).toBe("not-checked");
    expect(roleChangeCheck(missing("unavailable"), measured(true)).result).toBe("not-checked");
    expect(roleChangeCheck(measured(true), missing("unavailable")).result).toBe("not-checked");
  });

  it("compares with the last game played, blowouts included, not one sat out", () => {
    const log = [final("2026-12-20", 30), final("2026-12-22", 15, 40), final("2026-12-24", null)];

    expect(previousGame([...log, final(DATE, 30)], DATE)?.date).toBe("2026-12-22");
    expect(previousGame(log, "2026-12-20")).toBeNull();
  });
});

describe("roleChangeCauseCheck", () => {
  const benched = roleChangeCheck(measured(false), measured(true));
  const after = (minutes: number, roleChange = benched, normal = NORMAL_30) =>
    roleChangeCauseCheck(roleChange, final(DATE, minutes), normal).result;

  it("needs minutes the cut-off or more from normal, either way", () => {
    expect(after(30 - CUT.shortMinutes)).toBe("yes");
    expect(after(30 + CUT.shortMinutes)).toBe("yes");
    expect(after(30 - CUT.shortMinutes + 0.1)).toBe("no");
    expect(after(30 + CUT.shortMinutes - 0.1)).toBe("no");
  });

  it("is not checked when normal minutes or the game's are unknown, unless the role didn't change", () => {
    const sameRole = roleChangeCheck(measured(true), measured(true));
    const noNormal = { median: null, games: 2 };

    expect(roleChangeCauseCheck(benched, final(DATE, 20), noNormal)).toEqual({
      result: "not-checked",
      numbers: {
        started: false,
        startedPrevious: true,
        minutes: 20,
        normalMinutes: null,
        normalGames: 2,
      },
    });
    expect(roleChangeCauseCheck(benched, unknownLine(DATE), NORMAL_30).result).toBe("not-checked");
    expect(roleChangeCauseCheck(sameRole, final(DATE, 20), noNormal).result).toBe("no");
  });

  it("is not checked when a start is unknown, unless the minutes were normal", () => {
    const unknownRole = roleChangeCheck(measured(true), null);

    expect(after(20, unknownRole)).toBe("not-checked");
    expect(after(30, unknownRole)).toBe("no");
  });
});

describe("minutesTrendCheck", () => {
  const earlier = [30, 30, 30];

  it("needs every recent game to be the cut-off from the earlier median, either way", () => {
    const at = (...recent: number[]) => minutesTrendCheck(closeGames(...earlier, ...recent), DATE);
    const [up, down] = [30 + CUT.trendMinutes, 30 - CUT.trendMinutes];

    expect(at(up, up, up)).toEqual({
      result: "yes",
      numbers: {
        direction: "up",
        recentMinutes: [up, up, up],
        earlierMedian: 30,
        earlierGames: 3,
      },
    });
    expect(at(down, down, down)).toMatchObject({ result: "yes", numbers: { direction: "down" } });
    expect(at(up, up - 0.1, up)).toMatchObject({ result: "no", numbers: { direction: null } });
    expect(at(down, down + 0.1, down).result).toBe("no");
    expect(at(up, down, up).result).toBe("no");
  });

  it("needs the cut-off's number of games in a row", () => {
    const shorter = Array.from({ length: CUT.trendGames - 1 }, () => 40);

    expect(minutesTrendCheck(closeGames(...earlier, 30, ...shorter), DATE).result).toBe("no");
    expect(minutesTrendCheck(closeGames(...earlier, 40, ...shorter), DATE).result).toBe("yes");
  });

  it("leaves blowouts out and ignores games after the date", () => {
    const log = closeGames(...earlier, 36, 36, 36);

    expect(minutesTrendCheck([...log, final("2026-12-20", 12, 30)], DATE).result).toBe("yes");
    expect(minutesTrendCheck([...log, final("2026-12-30", 12)], DATE).result).toBe("yes");
  });

  it("is not checked with too few games, or when a recent game's minutes are unknown", () => {
    const log = closeGames(...earlier, 36, 36);

    expect(minutesTrendCheck(closeGames(30, 30, 36, 36, 36), DATE).result).toBe("not-checked");
    expect(minutesTrendCheck([...log, unknownLine("2026-12-20")], DATE).result).toBe("not-checked");
    expect(minutesTrendCheck([], DATE).result).toBe("not-checked");
  });
});

describe("findCause", () => {
  const no = { result: "no", numbers: {} } as const;
  const yes = { result: "yes", numbers: {} } as const;
  const unknown = { result: "not-checked", numbers: {} } as const;

  it("names every cause that matched", () => {
    expect(findCause({ blowout: yes, "foul-trouble": yes, "role-change": no })).toEqual({
      result: "verified",
      causes: ["blowout", "foul-trouble"],
      notChecked: ["teammate"],
    });
  });

  it("is no verified cause when none matched, and says which weren't checked, always the teammate effect", () => {
    expect(findCause({ blowout: no, "foul-trouble": unknown, "role-change": no })).toEqual({
      result: "no-verified-cause",
      causes: [],
      notChecked: ["foul-trouble", "teammate"],
    });
  });
});

describe("Sabonis on Dec 29: 20 minutes in a 43-point loss, with 1 foul", () => {
  const log = [
    final("2026-11-23", 30, -16),
    final("2026-11-25", 37, -19),
    final("2026-11-29", 31, -18),
    final("2026-11-30", 16, -8),
    final("2026-12-02", 33, -15),
    final("2026-12-06", 30, -13),
    final("2026-12-10", 29, 3),
    final("2026-12-13", 19, -12),
    final("2026-12-16", 21, -11),
    final("2026-12-18", 37, 11),
    final("2026-12-20", 36, -12),
    final("2026-12-21", 22, -33),
    final("2026-12-23", 36, -6),
    final("2026-12-27", 29, -5),
    final(DATE, 20, -43),
  ];
  const game = log[log.length - 1];
  const normal = normalMinutes(log, DATE);

  it("is a blowout, not foul trouble, and not a minutes trend", () => {
    const blowout = blowoutCheck(game, normal);
    const foulTrouble = foulTroubleCheck(game, normal, fouls(1));

    expect(blowout).toEqual({
      result: "yes",
      numbers: { margin: 43, minutes: 20, normalMinutes: 29.5, normalGames: 10 },
    });
    expect(foulTrouble.result).toBe("no");
    expect(minutesTrendCheck(log, DATE)).toMatchObject({
      result: "no",
      numbers: { recentMinutes: [36, 36, 29], earlierMedian: 30 },
    });
    expect(
      findCause({
        blowout,
        "foul-trouble": foulTrouble,
        "role-change": roleChangeCheck(measured(true), measured(true)),
      }).causes
    ).toEqual(["blowout"]);
  });
});
