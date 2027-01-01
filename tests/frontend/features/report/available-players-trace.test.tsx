/**
 * @vitest-environment happy-dom
 */
// One made-up league followed from Yahoo's data to what a manager and an agent
// read (FAN-253): who is listed, each category's chance, the plan, the order,
// the player's details and the agent's report.
import React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { AvailablePlayersCard } from "../../../../client/src/features/report/AvailablePlayersCard";
import { chanceText, winsText } from "../../../../client/src/features/report/streaming-text";
import type { WeekReport } from "../../../../client/src/features/report/week-report";
import { rounded } from "../../../../server/mcp/report-section";
import { getDailyReportTool } from "../../../../server/mcp/tools/get-daily-report";
import { actionsSection } from "../../../../server/mcp/tools/report-actions";
import { actionsReportSchema } from "../../../../shared/api/daily-report";
import { STANDARD_CATEGORIES, STAT } from "../../../support/builders";
import { REPORT_DATE, REPORT_FETCHED_AT } from "../../../support/daily-report";
import {
  contextOf,
  LEAGUE,
  playerKey,
  requestOf,
  type TestLeague,
} from "../../../support/report-actions";

const [WED, THU, FRI, SUN] = ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-15"];
const PUNTS = [STAT.fgPct, STAT.to];

const OURS = { pts: 20, reb: 8, ast: 4, stl: 1, blk: 1, tpm: 2, to: 2 };
const SHOTS = { fgm: 8, fga: 16, ftm: 3, fta: 4 };
const STARTER = { ...OURS, ...SHOTS };
const RIVAL = { ...STARTER, pts: 12 };
const SCORER = { ...STARTER, pts: 14, blk: 0 };
const PASSER = { ...STARTER, pts: 6, reb: 3, ast: 7 };

/** The user's guard slot is empty all week; the rival's second centre plays Thursday. */
const league: TestLeague = {
  mine: [{ id: 1, slot: "C", nbaTeam: "BOS", line: STARTER }],
  theirs: [
    { id: 2, slot: "C", nbaTeam: "BOS", line: STARTER },
    { id: 3, slot: "BN", nbaTeam: "NYK", line: RIVAL },
  ],
  available: [
    { id: 10, nbaTeam: "MIA", positions: ["PG"], line: PASSER },
    { id: 11, nbaTeam: "LAL", positions: ["SG"], line: SCORER },
    { id: 12, nbaTeam: "LAL", positions: ["PG"], line: STARTER, injury: "OFS" },
    { id: 13, nbaTeam: "LAL", positions: ["PG"], line: STARTER, injury: "O" },
    { id: 14, nbaTeam: "LAL", positions: ["PG"], line: STARTER, games: 3 },
    {
      ...{ id: 15, nbaTeam: "MIA", positions: ["SG"], line: RIVAL },
      ownership: { kind: "waivers", clearsOn: SUN },
    },
  ],
  schedule: {
    ...{ BOS: [WED, FRI], NYK: [THU], MIA: [WED, THU, SUN], LAL: [WED, FRI, SUN] },
    // A finished day to report on, played by a team nobody here is on.
    DEN: [REPORT_DATE],
  },
  final: [REPORT_DATE],
  savedPunts: PUNTS,
  addsUsed: 2,
};

type Line = typeof STARTER;

/** The math page's play rates, by games left: the share played and its variance. */
const PLAY = { 1: [0.911, 0.0811], 2: [0.894, 0.2539] } as const;
/** The math page's one-game luck, a × average^b. */
const LUCK: Record<string, readonly [a: number, b: number]> = {
  ...{ tpm: [1.225, 0.978], pts: [4.869, 0.858], reb: [1.585, 0.971], ast: [1.348, 1.002] },
  ...{ stl: [1.087, 0.933], blk: [1.158, 1.054], ft: [0.196, 0.943] },
};
/** Every made-up season is 10 games long. */
const SEASON_GAMES = 10;

/** The share of a normal curve below a point, by adding up its height. */
function below(point: number): number {
  const step = 0.001;
  let sum = 0;
  for (let x = -8 + step / 2; x < point; x += step) {
    sum += Math.exp(-(x * x) / 2) * step;
  }
  return sum / Math.sqrt(2 * Math.PI);
}

interface Left {
  readonly line: Line;
  readonly games: 1 | 2;
}

/** A team's final and its variance by the page's formulas: two games have counted, the rest are averages. */
function finish(starter: Line, left: readonly Left[], stat: keyof Line | "ft") {
  const total = (of: keyof Line) =>
    2 * starter[of] +
    left.reduce((sum, { line, games }) => sum + line[of] * games * PLAY[games][0], 0);
  const [a, b] = LUCK[stat];
  const rate = total("ftm") / total("fta");
  const variance = left.reduce((sum, { line, games }) => {
    const [share, spread] = PLAY[games];
    const expected = games * share;
    const luck = a * Math.max(stat === "ft" ? line.fta : line[stat], 0.1) ** b;
    const perGame = stat === "ft" ? line.ftm - rate * line.fta : line[stat];
    const uncertain = ((expected ** 2 + spread) * luck) / SEASON_GAMES;
    return sum + expected * luck + uncertain + spread * perGame ** 2;
  }, 0);
  return stat === "ft"
    ? { final: rate, variance: variance / total("fta") ** 2, total }
    : { final: total(stat), variance, total };
}

/** The chance to win a category with an added player's games at the 90% play rate, worked out from the page alone. */
function chanceWith(stat: keyof Line | "ft", added: Line, games: number): number {
  const mine = finish(STARTER, [{ line: STARTER, games: 2 }], stat);
  const theirs = finish(
    STARTER,
    [
      { line: STARTER, games: 2 },
      { line: RIVAL, games: 1 },
    ],
    stat
  );
  const more = (of: keyof Line) => mine.total(of) + added[of] * games * 0.9;
  const final = stat === "ft" ? more("ftm") / more("fta") : more(stat);
  return below((final - theirs.final) / Math.sqrt(mine.variance + theirs.variance));
}

const COUNTED = [
  ...(["tpm", "pts", "reb", "ast", "stl", "blk"] as const).map(
    (stat) => [stat, STAT[stat]] as const
  ),
  ["ft", STAT.ftPct] as const,
];
const LINES: Record<string, Line> = {
  [playerKey(10)]: PASSER,
  [playerKey(11)]: SCORER,
  [playerKey(15)]: RIVAL,
};

let agent: WeekReport;
let report: WeekReport;

beforeAll(async () => {
  const context = contextOf(league);
  const input = { leagueKey: LEAGUE, section: "actions" as const };
  agent = (await getDailyReportTool.run(input, context)) as unknown as WeekReport;
  const { body } = await actionsSection(
    { ...requestOf(league, PUNTS), forScreen: true },
    contextOf(league)
  );
  // What the web endpoint sends: the same rounding, through the same schema.
  const sent = actionsReportSchema.parse({
    status: "ready",
    fetchedAt: REPORT_FETCHED_AT,
    reportDate: REPORT_DATE,
    inCurrentWeek: true,
    yesterday: "reported",
    categories: STANDARD_CATEGORIES,
    ...(rounded(body) as object),
  });
  if (sent.status !== "ready") {
    throw new Error("The made-up league has a report");
  }
  report = sent;
});

describe("one league from Yahoo's data to the screen and the agent", () => {
  it("lists only the players who can help, with the nights they can play", () => {
    const { players, leftOut } = report.availableThisWeek;
    expect(leftOut).toMatchObject({ outForSeason: 1, tooFewGames: 1, out: 1 });
    const nights = Object.fromEntries(
      players.map((player) => [
        player.playerKey,
        [...player.countedNights, ...player.unusedNights].sort(),
      ])
    );
    expect(nights).toEqual({
      [playerKey(10)]: [WED, THU, SUN],
      [playerKey(11)]: [WED, FRI, SUN],
      // On waivers until Sunday.
      [playerKey(15)]: [SUN],
    });
  });

  it("gives the chances the math page's formulas give, before and after each player", () => {
    const { categoryChances, availableThisWeek } = report;
    for (const [stat, statId] of COUNTED) {
      expect(categoryChances?.[statId].chance).toBeCloseTo(chanceWith(stat, STARTER, 0), 2);
    }
    for (const { playerKey: key, plan, countedNights } of availableThisWeek.players) {
      const gains = COUNTED.map(([stat, statId]) => {
        const after = chanceWith(stat, LINES[key], countedNights.length);
        expect(plan?.chancesAfterOwnNights[statId]).toBeCloseTo(after, 2);
        return after - chanceWith(stat, STARTER, 0);
      });
      const own = gains.reduce((sum, gain) => sum + gain, 0);
      expect(plan?.ownWinsAdded).toBeCloseTo(own, 2);
    }
  });

  it("sorts by the whole plan's wins, within the adds left", () => {
    const { order, players } = report.availableThisWeek;
    const wins = players.map(({ plan }) => plan?.winsAdded ?? NaN);
    expect(wins).toEqual([...wins].sort((a, b) => b - a));
    expect(order).toMatchObject({ kind: "streaming", addsAllowed: 2, hypothetical: false });
    expect(order.kind === "streaming" && order.winsByAdds.at(-1)?.winsAdded).toBe(wins[0]);
    expect(players.some(({ plan }) => plan?.plannedAdds === 2)).toBe(true);
  });

  it("gives the agent the same lists and chances", () => {
    const { availableThisWeek, availableThisSeason, categoryChances, addsLeft } = report;
    expect(agent).toMatchObject({
      availableThisWeek,
      availableThisSeason,
      categoryChances,
      addsLeft,
    });
  });

  it("shows those numbers on the screen, in that order, and in each player's details", async () => {
    render(
      <AvailablePlayersCard
        report={report}
        punts={PUNTS}
        isRanking={false}
        savePunts={{ mutate: vi.fn() } as never}
      />
    );
    const { players } = report.availableThisWeek;
    const table = within(screen.getByTestId("available-players"));
    const names = table.getAllByRole("button");
    expect(names).toHaveLength(players.length);
    const user = userEvent.setup();
    for (const [index, { name, plan }] of players.entries()) {
      expect(names[index]).toHaveAccessibleName(name);
      await user.click(names[index]);
      const sheet = within(await screen.findByRole("dialog", { name }));
      const points = sheet.getByRole("row", { name: /^PTS/ });
      const now = report.categoryChances?.[STAT.pts].chance ?? null;
      const shown = [now, plan?.chancesAfterOwnNights[STAT.pts] ?? null];
      if (plan?.plannedAdds === 2) {
        shown.push(plan.chancesAfterLaterAdds[STAT.pts]);
      }
      const cells = within(points).getAllByRole("cell");
      expect(cells.map((cell) => cell.textContent)).toEqual(
        shown.map((chance) => chanceText(chance, false))
      );
      const total = within(sheet.getByRole("row", { name: /^Category wins added/ }));
      expect(total.getAllByRole("cell").at(-1)).toHaveTextContent(winsText(plan?.winsAdded ?? NaN));
      await user.keyboard("{Escape}");
    }
  });
});
