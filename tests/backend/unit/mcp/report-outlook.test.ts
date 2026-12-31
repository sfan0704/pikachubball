import { describe, expect, it } from "vitest";
import { actionsSection } from "../../../../server/mcp/tools/report-actions";
import type { Last30View, WeekDiffView } from "../../../../shared/api/daily-report";
import { STAT } from "../../../support/builders";
import { contextOf, playerKey, requestOf, type TestLeague } from "../../../support/report-actions";

const [WED, THU, FRI, SUN] = ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-15"];

/** Two days are played: my centre against a centre and a guard, everyone at their average. */
const LEAGUE: TestLeague = {
  mine: [
    { id: 1, slot: "C", nbaTeam: "BOS", line: { pts: 20 } },
    { id: 2, slot: "BN", nbaTeam: "NYK", line: { pts: 6 } },
  ],
  theirs: [
    { id: 3, slot: "C", nbaTeam: "BOS", line: { pts: 24 } },
    { id: 4, slot: "G", nbaTeam: "MIA", line: { pts: 14 } },
  ],
  available: [{ id: 10, nbaTeam: "MIA", positions: ["PG"], line: { pts: 9 } }],
  schedule: { BOS: [WED, FRI], NYK: [THU], MIA: [WED, THU, SUN] },
};

interface Outlook {
  readonly diff: WeekDiffView | null;
  readonly last30: Record<string, Last30View>;
}

async function outlook(league: Partial<TestLeague> = {}, forScreen = true) {
  const all = { ...LEAGUE, ...league };
  const { body } = await actionsSection({ ...requestOf(all), forScreen }, contextOf(all));
  return (body as { outlook?: Outlook }).outlook;
}

describe("the week's outlook", () => {
  it("compares the starters' games so far and those left", async () => {
    const { diff } = (await outlook()) ?? {};
    // 40 against 76 so far, then 2 games of 20 against 2 of 24 and 3 of 14.
    expect(diff?.categories[STAT.pts]).toMatchObject({
      total: -36,
      fromGames: -36,
      fromPlay: 0,
      toCome: -50,
      final: -86,
      finalResult: "loss",
    });
    expect(diff?.gamesLeft).toEqual({ mine: 2, theirs: 5 });
  });

  it("leaves out the games of a starter who is out", async () => {
    const [centre, guard] = LEAGUE.theirs;
    const { diff } = (await outlook({ theirs: [centre, { ...guard, injury: "O" }] })) ?? {};
    expect(diff?.gamesLeft).toEqual({ mine: 2, theirs: 2 });
    expect(diff?.categories[STAT.pts]).toMatchObject({ total: -36, toCome: -8 });
  });

  it("gives the ranked players' last 30 days", async () => {
    const { last30 } = (await outlook()) ?? {};
    expect(Object.keys(last30 ?? {})).toEqual([playerKey(10)]);
    expect(last30?.[playerKey(10)][STAT.pts]).toEqual({ value: 9, shade: 2 });
  });

  it("has no diff in a week without an opponent, and isn't in the agents' report", async () => {
    expect((await outlook({ noOpponent: true }))?.diff).toBeNull();
    expect(await outlook({}, false)).toBeUndefined();
  });
});
