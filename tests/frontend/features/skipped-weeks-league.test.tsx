/**
 * @vitest-environment happy-dom
 */
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TeamTable } from "@shared/domain";
import {
  explanationItems,
  luckLines,
  teamSummary,
} from "../../../client/src/features/daily-stats/league-explanation-model";
import {
  seasonPeriod,
  standingsRows,
  weekPeriod,
} from "../../../client/src/features/daily-stats/league-standings-model";
import { FreshnessProvider } from "../../../client/src/api/freshness";
import { StandingsTable } from "../../../client/src/features/daily-stats/StandingsTable";
import { TeamStanding } from "../../../client/src/features/daily-stats/TeamStanding";
import { buildLeagueSettings, buildTeamTable, withWeekGames } from "../../support/builders";
import { defined } from "../../support/defined";

const T = (n: number) => `466.l.1.t.${n}`;
const STRONG = {
  pts: 700,
  reb: 300,
  ast: 200,
  stl: 60,
  blk: 40,
  tpm: 90,
  to: 50,
  fgm: 260,
  ftm: 90,
};
const WEAK = { pts: 400, reb: 150, ast: 90, stl: 20, blk: 10, tpm: 30, to: 90, fgm: 200, ftm: 60 };
const NORMAL = [35, 35, 35, 35];
/** Team 4 started a few players: 10 games against a median of 35. */
const T4_SAT = [35, 35, 35, 10];

/** Four teams in week `n` of a league in week 3; team 4 meets team 1 and goes 0–2–7. */
function week(n: number, games: number | readonly number[] = NORMAL): TeamTable {
  const table = buildTeamTable(
    [STRONG, WEAK, { ...WEAK, pts: 450 }, { ...STRONG, pts: 650, reb: 250 }],
    {
      scope: { kind: "week", week: n },
      settings: buildLeagueSettings({ startWeek: 1, currentWeek: 3 }),
      pairings: [
        { teamKeys: [T(1), T(4)], winnerTeamKey: T(1), isTied: false },
        { teamKeys: [T(2), T(3)], winnerTeamKey: T(3), isTied: false },
      ],
    }
  );
  return withWeekGames(table, games);
}

/** The season table: Yahoo's records cover the two finished weeks. */
function season(): TeamTable {
  const base = week(3);
  const records = [
    { wins: 4, losses: 0, ties: 14 },
    { wins: 0, losses: 18, ties: 0 },
    { wins: 18, losses: 0, ties: 0 },
    { wins: 0, losses: 4, ties: 14 },
  ];
  return {
    ...base,
    scope: { kind: "season" },
    teams: base.teams.map((team, index) => ({ ...team, record: defined(records[index]) })),
  };
}

const yours = (table: TeamTable, period: ReturnType<typeof weekPeriod>, teamKey = T(4)) =>
  explanationItems(table, period, teamKey).find((item) => item.term === "Skipped week")?.yours;

describe("a week with a skipped team", () => {
  const table = week(2, T4_SAT);
  const period = weekPeriod(table);

  it("keeps the skipped team's place and record but gives it no all-play or luck", () => {
    const rows = standingsRows(table, T(1), period, "record");
    const sat = defined(rows.find((row) => row.teamKey === T(4)));
    expect(sat).toMatchObject({ skipped: true, record: "0–2–7", allPlayRank: null, luck: null });
    expect(rows.filter((row) => row.skipped)).toHaveLength(1);
    expect(defined(rows.find((row) => row.teamKey === T(1))).luck).not.toBeNull();
  });

  it("sorts skipped teams last by all-play and by luck, but not by record", () => {
    // Team 1, first on record, sat this week.
    const t1Sat = week(2, [10, 35, 35, 35]);
    const keys = (sort: "record" | "all-play" | "luck") =>
      standingsRows(t1Sat, T(2), weekPeriod(t1Sat), sort).map((row) => row.teamKey);
    expect(keys("all-play").at(-1)).toBe(T(1));
    expect(keys("luck").at(-1)).toBe(T(1));
    expect(keys("record")[0]).toBe(T(1));
  });

  it("shows Standing and This week on the team sheet, with no luck maths", () => {
    expect(teamSummary(table, period, T(4))).toEqual([
      { label: "Standing", value: "4th", detail: "0–2–7" },
      { label: "This week", value: "Skipped", detail: "10 games, median 35" },
    ]);
    expect(luckLines(table, period, T(4))).toBeNull();
  });

  it("says in the ⓘ which teams were skipped and which counted", () => {
    expect(yours(table, period)).toBe("You: skipped (10 games, median 35).");
    expect(yours(table, period, T(1))).toBe("You: counted.");
    expect(
      explanationItems(table, period, T(4)).find((item) => item.term === "Skipped week")?.text
    ).toBe("Under half the league's median games in a week: no all-play or luck that week.");
  });

  it("says games unknown when Yahoo didn't give them", () => {
    const unknown: TeamTable = {
      ...week(2),
      teams: week(2).teams.map((team) => (team.teamKey === T(4) ? { ...team, games: null } : team)),
    };
    const unknownPeriod = weekPeriod(unknown);
    expect(teamSummary(unknown, unknownPeriod, T(4))[1]?.detail).toBe("games unknown");
    expect(yours(unknown, unknownPeriod)).toBe("You: skipped (games unknown).");
  });
});

describe("a season with skipped weeks", () => {
  it("adds no Weeks line when every week counted", () => {
    const period = seasonPeriod(season(), [week(1), week(2), week(3)]);
    expect(luckLines(season(), period, T(4))?.[0]?.label).toBe("Real wins");
    expect(yours(season(), period)).toBe("You: every week counted.");
  });

  it("names the skipped week and takes its result off the record luck uses", () => {
    const period = seasonPeriod(season(), [week(1), week(2, T4_SAT), week(3)]);
    const lines = defined(luckLines(season(), period, T(4)));
    expect(lines.slice(0, 2)).toEqual([
      { label: "Weeks", how: "skipped week 2", value: "2 of 3" },
      { label: "Real wins", how: "0 won + 7 ties as half", value: "3.5" },
    ]);
    expect(yours(season(), period)).toBe("You: week 2 skipped.");
  });

  it("lists several skipped weeks", () => {
    const period = seasonPeriod(season(), [week(1, T4_SAT), week(2, T4_SAT), week(3)]);
    expect(defined(luckLines(season(), period, T(4)))[0]).toEqual({
      label: "Weeks",
      how: "skipped week 1, week 2",
      value: "1 of 3",
    });
    expect(yours(season(), period)).toBe("You: week 1, week 2 skipped.");
  });

  it("leaves Yahoo's record alone for a skipped week still in progress", () => {
    const period = seasonPeriod(season(), [week(1), week(2), week(3, T4_SAT)]);
    const lines = defined(luckLines(season(), period, T(4)));
    expect(lines[0]).toEqual({ label: "Weeks", how: "skipped week 3", value: "2 of 3" });
    expect(lines[1]).toEqual({ label: "Real wins", how: "0 won + 14 ties as half", value: "7.0" });
  });

  it("has no Skipped marker in the season's standings", () => {
    const period = seasonPeriod(season(), [week(1, T4_SAT), week(2), week(3)]);
    expect(standingsRows(season(), T(1), period, "luck").some((row) => row.skipped)).toBe(false);
  });
});

describe("skipped weeks on screen", () => {
  it("shows Skipped across the all-play and luck columns of the Standings", () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <FreshnessProvider>
          <StandingsTable
            table={week(2, T4_SAT)}
            leagueKey="466.l.1"
            myTeamKey={T(1)}
            sort="record"
            pickedTeamKey={null}
            heading={null}
            onSort={() => undefined}
            onOpenTeam={() => undefined}
            onPickLeague={() => undefined}
            tableFailed={false}
          />
        </FreshnessProvider>
      </QueryClientProvider>
    );
    const cell = within(screen.getByTestId(`standings-row-${T(4)}`)).getByTestId("row-skipped");
    expect(cell).toHaveTextContent("Skipped");
    expect(cell).toHaveAttribute("colspan", "2");
    expect(
      within(screen.getByTestId(`standings-row-${T(1)}`)).queryByTestId("row-skipped")
    ).toBeNull();
  });

  it("shows two boxes and no luck maths on a skipped team's sheet", () => {
    const table = week(2, T4_SAT);
    render(
      <TeamStanding
        table={table}
        teamKey={T(4)}
        allPlay={{ period: weekPeriod(table), error: null, retry: () => undefined }}
        allPlayErrorShown={false}
        onPickLeague={() => undefined}
      />
    );
    const strip = screen.getByTestId("team-summary");
    expect(strip).toHaveClass("grid-cols-2");
    expect(within(strip).getByText("This week").parentElement).toHaveTextContent(
      "This weekSkipped10 games, median 35"
    );
    expect(screen.queryByTestId("luck-math")).toBeNull();
  });

  it("starts a season sheet's luck maths with the weeks that counted", () => {
    const period = seasonPeriod(season(), [week(1), week(2, T4_SAT), week(3)]);
    render(
      <TeamStanding
        table={season()}
        teamKey={T(4)}
        allPlay={{ period, error: null, retry: () => undefined }}
        allPlayErrorShown={false}
        onPickLeague={() => undefined}
      />
    );
    expect(screen.getAllByTestId("luck-line")[0]).toHaveTextContent("Weeksskipped week 22 of 3");
    expect(screen.getByTestId("team-summary")).toHaveClass("grid-cols-3");
  });
});
