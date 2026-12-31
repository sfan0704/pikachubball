import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { ToolContext } from "../../../../server/mcp/agent-tool";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import {
  REPORT_WRITING_RULES,
  WRITING_RULES_POINTER,
} from "../../../../server/mcp/report-writing-rules";
import { readDailyReport } from "../../../../server/mcp/daily-report";
import { myPlayersSection } from "../../../../server/mcp/tools/report-players";
import { getDailyReportTool } from "../../../../server/mcp/tools/get-daily-report";
import {
  measured,
  missing,
  missingLine,
  REPORT_RULES_VERSION,
  type StatLine,
  type TeamTable,
} from "../../../../shared/domain";
import { buildLeagueSettings, buildStatLine, buildTeamTable } from "../../../support/builders";
import { noProjectionHistory } from "../../../support/context";

const LEAGUE = "466.l.1";
const T = (n: number) => `${LEAGUE}.t.${n}`;
const P = (n: number) => `466.p.${n}`;
const DATE = "2026-12-29";
/** Dec 30, 10 AM US Eastern. */
const NOW = Date.parse("2026-12-30T15:00:00.000Z");
type Json = Record<string, unknown>;

/** A finished game: minutes (null for one sat out), the player's team's margin, and points. */
function game(date: string, minutes: number | null, margin = 5, pts = 20) {
  const line: StatLine =
    minutes === null
      ? missingLine("didNotPlay")
      : {
          ...buildStatLine({ pts }),
          stats: { ...buildStatLine({ pts }).stats, "2": measured(minutes) },
        };
  return {
    gameId: `${date}-g`,
    date,
    opponent: "BOS",
    isHome: true,
    state: {
      kind: "final" as const,
      tipOff: `${date}T23:30:00.000Z`,
      result: margin >= 0 ? ("W" as const) : ("L" as const),
      ownScore: 100 + margin,
      opponentScore: 100,
    },
    minutes: minutes === null ? missing("didNotPlay") : measured(minutes),
    line,
  };
}

const tonight = {
  ...game("2026-12-30", null),
  state: { kind: "scheduled" as const, tipOff: "2026-12-31T00:30:00.000Z" },
  minutes: missing("notYetPlayed"),
  line: missingLine("notYetPlayed"),
};

/** The Dec 29 Sabonis pattern: 20 minutes in a 43-point loss, after ordinary games. */
const BLOWN_OUT = [
  tonight,
  game(DATE, 20, -43),
  game("2026-12-27", 29),
  game("2026-12-25", 36),
  game("2026-12-23", 36),
  game("2026-12-20", 30),
  game("2026-12-18", 29),
];

/** Each player's log by key: 1 to 3 are the user's, 4 is the opponent's. */
const LOGS: Record<string, ReturnType<typeof game>[]> = {
  [P(1)]: BLOWN_OUT as ReturnType<typeof game>[],
  [P(2)]: [game(DATE, null), game("2026-12-27", 30)],
  [P(3)]: [game("2026-12-28", 30)],
  [P(4)]: [game(DATE, 31)],
};

const table = buildTeamTable([{}, {}], {
  settings: buildLeagueSettings({ currentWeek: 2 }),
  pairings: [{ teamKeys: [T(1), T(2)], winnerTeamKey: null, isTied: false }],
});

interface Options {
  readonly status?: "preseason" | "active" | "finished";
  readonly table?: TeamTable;
  readonly weekStarts?: readonly [string, string];
  readonly logs?: typeof LOGS;
  readonly fouls?: number;
  /** The stat ids saved as punts; null, the default, when the user never chose. */
  readonly savedPunts?: readonly string[] | null;
}

const player = (key: string) => ({
  player: {
    playerKey: key,
    name: `Name of ${key}`,
    nbaTeam: "SAC",
    positions: ["C"],
    injuryToday: key === P(2) ? { designation: "O", reason: "Knee" } : null,
  },
  slot: "C",
  isStartingSlot: true,
  line: missingLine("noGame"),
});

function contextWith(options: Options = {}) {
  const logs = options.logs ?? LOGS;
  const starts = options.weekStarts ?? ["2026-12-21", "2026-12-28"];
  const source = {
    getSchedule: vi.fn(async () => ({ teams: [{ nbaTeam: "SAC", games: logs[P(1)] }] })),
    getWeeks: vi.fn(async () => ({
      weeks: starts.map((start, index) => ({ week: index + 1, start, end: start })),
    })),
    getTeamDay: vi.fn(async (_league: string, teamKey: string, date: string) => ({
      teamKey,
      date,
      players: (teamKey === T(1) ? [P(1), P(2), P(3)] : [P(4)]).map(player),
    })),
    getGameLogs: vi.fn(async (_league: string, keys: readonly string[]) => ({
      players: keys.map((playerKey) => ({ playerKey, nbaTeam: "SAC", games: logs[playerKey] })),
    })),
    getPlayerStats: vi.fn(async (_league: string, _period: string, keys: readonly string[]) => ({
      players: keys.map((playerKey) => ({ playerKey, ...seasonOf(logs[playerKey]) })),
    })),
    getFoulsAndStarts: vi.fn(async (_league: string, date: string, keys: readonly string[]) => ({
      date,
      players: keys.map((playerKey) => ({
        playerKey,
        fouls: measured(options.fouls ?? 1),
        fouledOut: measured(false),
        // On the bench on the report date only.
        started: measured(date !== DATE),
      })),
    })),
  };
  const clock = { now: () => NOW };
  const getPunts = vi.fn(async () => options.savedPunts ?? null);
  const storage = { ownsLeague: async () => true, getPunts } as unknown as ToolContext["storage"];
  const getWeek = vi.fn(async () => options.table ?? table);
  const context: ToolContext = {
    storage,
    clock,
    leagues: {
      listLeagues: async () => [
        {
          leagueKey: LEAGUE,
          teamKey: T(1),
          name: "Test",
          season: 2026,
          status: options.status ?? "active",
        },
      ],
      getSeason: async () => table,
      getWeek,
      getLeagueRules: async () => {
        throw new Error("the player sections never read league rules");
      },
    },
    dailyStats: () => ({ storage, clock, source: source as unknown as DailyStatsSource }),
    today: () => "2026-12-30",
    projectionHistory: noProjectionHistory,
  };
  return { context, source, getWeek, getPunts };
}

function seasonOf(log: ReturnType<typeof game>[]) {
  const last = log.find((entry) => entry.minutes.kind === "value");
  return { gamesPlayed: 1, line: last?.line ?? missingLine("didNotPlay") };
}

const report = (context: ToolContext, asked: Json = {}) =>
  getDailyReportTool.run(
    { leagueKey: LEAGUE, punts: "none", section: "my_players", ...asked },
    context
  ) as Promise<Json & { players: Json[]; notPlayed: Json[] }>;

describe("get_daily_report", () => {
  it("covers the last finished day, with each player's line, form and findings", async () => {
    const { context } = contextWith();
    const body = await report(context);

    expect(body).toMatchObject({
      status: "ready",
      section: "my_players",
      reportDate: DATE,
      week: 2,
      inCurrentWeek: true,
      rulesVersion: REPORT_RULES_VERSION,
      dataFingerprint: expect.stringMatching(/^[0-9a-f]{16}$/),
      team: { teamKey: T(1), teamName: "Team 1" },
    });
    expect(body.players).toHaveLength(1);
    expect(body.players[0]).toMatchObject({
      playerKey: P(1),
      line: {
        id: `${P(1)}.line`,
        source: "Yahoo Fantasy",
        status: "verified",
        game: { state: "final", result: "L", score: "57-100" },
        minutes: { value: 20 },
        stats: { "12": { value: 20 } },
        fouls: { value: 1 },
        startedGame: { value: false },
      },
      form: { last14: { from: "2026-12-16", to: DATE, gamesPlayed: 6 } },
      findings: {
        blowout: {
          source: "Pikachu rules",
          status: "verified",
          result: "yes",
          numbers: { margin: 43, minutes: 20, normalMinutes: 30, normalGames: 5 },
        },
        foulTrouble: { result: "no", numbers: { fouls: 1 } },
        roleChange: { result: "yes", numbers: { started: false, startedPrevious: true } },
        cause: {
          status: "verified",
          result: "verified",
          causes: ["blowout", "role-change"],
          notChecked: ["teammate"],
        },
      },
    });
    // Whom to sell or drop is the reader's call, so shooting is a number, never a finding.
    expect(body.players[0].findings).not.toHaveProperty("sellHigh");
    const { form } = body.players[0] as { form: Record<string, Json> };
    expect(form.season).toHaveProperty("shootingEfficiency");
    expect(form.last14).toHaveProperty("shootingEfficiency");
    const line = body.players[0].line as { stats: Json };
    expect(Object.keys(line.stats)).toHaveLength(table.settings.categories.length);
  });

  it("finds a role change but doesn't call it the cause when minutes were normal", async () => {
    const usual = ["27", "25", "23", "20"].map((day) => game(`2026-12-${day}`, 24));
    const log = [game(DATE, 24), ...usual];
    const body = await report(contextWith({ logs: { ...LOGS, [P(1)]: log } }).context);

    expect(body.players[0].findings).toMatchObject({
      roleChange: { result: "yes" },
      cause: { result: "no-verified-cause", causes: [], notChecked: ["teammate"] },
    });
  });

  it("leaves a role change unchecked as a cause when normal minutes are unknown", async () => {
    const log = [game(DATE, 12), game("2026-12-27", 24)];
    const body = await report(contextWith({ logs: { ...LOGS, [P(1)]: log } }).context);

    expect(body.players[0].findings).toMatchObject({
      roleChange: { result: "yes" },
      cause: { status: "not-checked", causes: [], notChecked: ["role-change", "teammate"] },
    });
  });

  it("lists players who sat out or had no game apart, with Yahoo's injury tag", async () => {
    const { context } = contextWith();
    const body = await report(context);

    expect(body.notPlayed).toMatchObject([
      {
        playerKey: P(2),
        reason: "did-not-play",
        injury: { id: `${P(2)}.injury`, tag: { designation: "O", reason: "Knee" } },
      },
      { playerKey: P(3), reason: "no-game", injury: { tag: null } },
    ]);
  });

  it("reads each game log once, and fouls only for the players and dates it needs", async () => {
    const { context, source } = contextWith();
    await report(context);

    expect(source.getGameLogs).toHaveBeenCalledTimes(1);
    expect(source.getFoulsAndStarts.mock.calls).toEqual([
      [LEAGUE, DATE, [P(1)]],
      [LEAGUE, "2026-12-27", [P(1)]],
    ]);
  });

  it("gives this week's opponent in the same format; a player with one game has unchecked rules", async () => {
    const { context } = contextWith();
    const body = await report(context, { section: "opponent_players" });

    expect(body.team).toEqual({ teamKey: T(2), teamName: "Team 2" });
    expect(body.players[0]).toMatchObject({
      playerKey: P(4),
      findings: {
        roleChange: { status: "not-checked", result: "not-checked" },
        minutesTrend: { status: "not-checked" },
        cause: { status: "not-checked", result: "no-verified-cause", causes: [] },
      },
    });
  });

  it("says there is no opponent in a week without one", async () => {
    const { context } = contextWith({ table: { ...table, pairings: [] } });
    const body = await report(context, { section: "opponent_players" });

    expect(body).toMatchObject({ team: null, players: [], message: expect.any(String) });
  });

  it("gives players with no name for the team when Yahoo's week table leaves it out, and none played", async () => {
    const quiet = { ...LOGS, [P(1)]: [game(DATE, null)] };
    const { context, source } = contextWith({ table: { ...table, teams: [] }, logs: quiet });
    const body = await report(context);

    expect(body).toMatchObject({ team: { teamKey: T(1), teamName: null }, players: [] });
    expect(body.notPlayed).toHaveLength(3);
    expect(source.getFoulsAndStarts).not.toHaveBeenCalled();
    expect(source.getPlayerStats).not.toHaveBeenCalled();
  });

  it("gives identical output for the same data; only the data moves the fingerprint, never the punts", async () => {
    const first = await report(contextWith().context);
    const again = await report(contextWith().context);
    const punting = await report(contextWith().context, { punts: ["TO"] });
    const corrected = await report(contextWith({ fouls: 2 }).context);

    expect(JSON.stringify(again)).toBe(JSON.stringify(first));
    expect(punting.dataFingerprint).toBe(first.dataFingerprint);
    expect(corrected.dataFingerprint).not.toBe(first.dataFingerprint);
  });

  it("says when the day belongs to last week's matchup", async () => {
    const { context } = contextWith({ weekStarts: ["2026-12-21", "2026-12-30"] });
    expect(await report(context)).toMatchObject({ inCurrentWeek: false });
  });
});

describe("get_daily_report writing rules", () => {
  it("come whole with my_players, and the other sections point to them", async () => {
    const mine = await report(contextWith().context);
    const theirs = await report(contextWith().context, { section: "opponent_players" });
    expect(mine.writingRules).toEqual(REPORT_WRITING_RULES);
    expect(theirs.writingRules).toBe(WRITING_RULES_POINTER);
  });

  it("name every section of the report and every input its calls need", () => {
    const before = REPORT_WRITING_RULES.before.join(" ");
    const { properties = {}, required = [] } = z.toJSONSchema(z.object(getDailyReportTool.input));
    const { section } = properties;
    const sections = typeof section === "object" ? (section.enum ?? []) : [];
    expect(sections).toContain("my_players");
    for (const name of [...required, ...sections]) {
      expect(before).toContain(name);
    }
  });

  it("are left out when there is no report to write", async () => {
    const body = await report(contextWith({ status: "preseason" }).context);
    expect(body).not.toHaveProperty("writingRules");
  });
});

describe("get_daily_report punts", () => {
  it("takes category names in any case, or stat ids, and names them back", async () => {
    const { context } = contextWith();
    const body = await report(context, { punts: ["ft%", "19"] });

    expect(body.punts).toEqual([
      { statId: "8", name: "FT%" },
      { statId: "19", name: "TO" },
    ]);
  });

  it("refuses a category the league doesn't have, naming the ones it has", async () => {
    const { context, source } = contextWith();
    await expect(report(context, { punts: ["TO", "dunks"] })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: expect.stringMatching(/no category dunks\..*FG% \(5\)/),
    });
    expect(source.getSchedule).not.toHaveBeenCalled();
  });

  const TO = { statId: "19", name: "TO" };
  const none = undefined;

  it.each([
    [
      "the saved ones, without one the league no longer has",
      none,
      ["19", "999"],
      [TO],
      "saved",
      [TO],
    ],
    ["a saved choice of none", none, [], [], "saved", []],
    ["the request's, beside different saved ones", "none", ["19"], [], "request", [TO]],
    ["the request's, when nothing was ever saved", ["TO"], null, [TO], "request", null],
  ])("uses %s", async (_name, punts, savedPunts, used, puntsSource, saved) => {
    const { context, getPunts } = contextWith({ savedPunts });
    const body = await report(context, { punts });

    expect(body).toMatchObject({ status: "ready", punts: used, puntsSource, savedPunts: saved });
    expect(getPunts).toHaveBeenCalledWith(LEAGUE, T(1));
  });

  it("asks for them when none were sent or ever saved, and never reads that as none", async () => {
    const { context, source } = contextWith({ savedPunts: null });
    const body = await report(context, { punts: undefined });

    expect(body).toMatchObject({
      status: "punts-not-chosen",
      message: expect.stringContaining("Ask them"),
    });
    expect(body).not.toHaveProperty("punts");
    expect(source.getSchedule).not.toHaveBeenCalled();
  });

  it.each([undefined, "none"])(
    "fails when the saved ones can't be read (sent: %s)",
    async (punts) => {
      const { context, getPunts } = contextWith();
      getPunts.mockRejectedValue(new Error("Supabase punts read failed"));
      await expect(report(context, { punts })).rejects.toThrow("punts read failed");
    }
  );
});

describe("get_daily_report without a report", () => {
  it.each([
    ["preseason", "season-not-started"],
    ["finished", "season-finished"],
  ] as const)("says a %s league has none, without reading it", async (status, expected) => {
    const { context, source, getWeek } = contextWith({ status });
    const body = await report(context);

    expect(body).toMatchObject({ status: expected, message: expect.any(String) });
    expect(body).not.toHaveProperty("players");
    expect(getWeek).not.toHaveBeenCalled();
    expect(source.getSchedule).not.toHaveBeenCalled();
  });

  it("says the season hasn't started when the last finished day was before the first week", async () => {
    const { context } = contextWith({ weekStarts: ["2026-12-30", "2027-01-04"] });
    expect(await report(context)).toMatchObject({ status: "season-not-started" });
  });

  it("says when no NBA day has finished", async () => {
    const { context } = contextWith({ logs: { ...LOGS, [P(1)]: [] } });
    expect(await report(context)).toMatchObject({ status: "no-finished-games" });
  });
});

describe("the day a report covers, as the Analytics screen says it", () => {
  const yesterday = async (games: ReturnType<typeof game>[]) => {
    const { context } = contextWith({ logs: { ...LOGS, [P(1)]: games } });
    const read = await readDailyReport(context, {
      leagueKey: LEAGUE,
      teamKey: T(2),
      punts: () => ({ punted: [] }),
      read: myPlayersSection,
      forScreen: false,
    });
    return read.status === "ready" ? [read.reportDate, read.yesterday] : [read.status];
  };
  const unfinished = { ...tonight, date: DATE } as unknown as ReturnType<typeof game>;

  it("is yesterday once its games are final", async () => {
    expect(await yesterday([game(DATE, 30)])).toEqual([DATE, "reported"]);
  });

  it("is an earlier day when yesterday had no games, or has one still open", async () => {
    const earlier = game("2026-12-27", 30);
    expect(await yesterday([earlier])).toEqual(["2026-12-27", "no-games"]);
    expect(await yesterday([unfinished, earlier])).toEqual(["2026-12-27", "not-finished"]);
  });
});
