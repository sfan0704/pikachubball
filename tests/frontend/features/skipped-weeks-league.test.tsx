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
  luckStory,
  teamSummary,
} from "../../../client/src/features/daily-stats/league-explanation-model";
import {
  seasonPeriod,
  standingsRows,
  weekPeriod,
} from "../../../client/src/features/daily-stats/league-standings-model";
import { FreshnessProvider } from "../../../client/src/api/freshness";
import type { StandingsSort } from "../../../client/src/features/league/league-board-state";
import { CategoryRankGrid } from "../../../client/src/features/daily-stats/CategoryRankGrid";
import { teamCells } from "../../../client/src/features/daily-stats/league-board-model";
import { categoryGrid } from "../../../client/src/features/daily-stats/league-categories-model";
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
    expect(sat).toMatchObject({
      skipped: true,
      record: "0–2–7",
      allPlayRank: null,
      perGameRank: null,
      luck: null,
    });
    expect(rows.filter((row) => row.skipped)).toHaveLength(1);
    expect(defined(rows.find((row) => row.teamKey === T(1))).luck).not.toBeNull();
  });

  it("sorts skipped teams last by all-play, per game and luck, but not by record", () => {
    // Team 1, first on record, sat this week.
    const t1Sat = week(2, [10, 35, 35, 35]);
    const keys = (sort: StandingsSort) =>
      standingsRows(t1Sat, T(2), weekPeriod(t1Sat), sort).map((row) => row.teamKey);
    expect(keys("all-play").at(-1)).toBe(T(1));
    expect(keys("per-game").at(-1)).toBe(T(1));
    expect(keys("luck").at(-1)).toBe(T(1));
    expect(keys("record")[0]).toBe(T(1));
  });

  it("shows Standing and This week on the team sheet, with no luck maths", () => {
    expect(teamSummary(table, period, T(4))).toEqual([
      { label: "Standing", value: "4th", detail: "0–2–7" },
      { label: "This week", value: "Skipped", detail: "10 games, median 35" },
    ]);
    expect(luckStory(table, period, T(4))).toBeNull();
  });

  it("says in the ⓘ which teams were skipped and which counted", () => {
    expect(yours(table, period)).toBe("You: skipped (10 games, median 35).");
    expect(yours(table, period, T(1))).toBe("You: counted.");
    expect(
      explanationItems(table, period, T(4)).find((item) => item.term === "Skipped week")?.text
    ).toBe(
      "Under 70% of the league's median games in a finished week: no all-play, per game, luck or category ranks that week."
    );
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

describe("category ranks in a week with a skipped team", () => {
  // Team 1, best in PTS, sat this week.
  const table = week(2, [10, 35, 35, 35]);
  const pts = (from: TeamTable, key: string) =>
    defined(teamCells(from, key).find((cell) => cell.label === "PTS"));

  it("ranks the other teams as if the skipped team weren't there", () => {
    expect(pts(week(2), T(4)).rank).toBe(2);
    expect(pts(table, T(4)).rank).toBe(1);
  });

  it("keeps the skipped team's totals but gives it no ranks", () => {
    expect(teamCells(table, T(1)).every((cell) => cell.rank === null)).toBe(true);
    expect(pts(table, T(1)).text).toBe("700");
  });

  it("ranks a low-games team while the week is still in progress", () => {
    expect(pts(week(3, [10, 35, 35, 35]), T(1)).rank).toBe(1);
  });

  it("puts the skipped team last when a category is picked, and in its place otherwise", () => {
    const picked = categoryGrid(table, T(2), pts(table, T(1)).statId).rows;
    expect(picked.map((row) => row.teamKey)).toEqual([T(4), T(3), T(2), T(1)]);
    expect(picked.at(-1)).toMatchObject({ skipped: true, total: "700" });
    expect(categoryGrid(table, T(2), null).rows[0]).toMatchObject({ teamKey: T(1), skipped: true });
  });

  it("ranks every team in Season totals", () => {
    const rows = categoryGrid(season(), T(2), null).rows;
    expect(rows.some((row) => row.skipped)).toBe(false);
  });

  it("shows Skipped across the grid's rank columns", () => {
    render(
      <CategoryRankGrid
        table={table}
        myTeamKey={T(2)}
        category={null}
        pickedTeamKey={null}
        heading={null}
        onPick={() => undefined}
        onOpenTeam={() => undefined}
      />
    );
    const cell = within(screen.getByTestId(`grid-row-${T(1)}`)).getByTestId("row-skipped");
    expect(cell).toHaveTextContent("Skipped");
    expect(cell).toHaveAttribute("colspan", "9");
  });
});

describe("a season with skipped weeks", () => {
  it("adds no note when every week counted", () => {
    const period = seasonPeriod(season(), [week(1), week(2), week(3)]);
    expect(defined(luckStory(season(), period, T(4))).note).toBeNull();
    expect(yours(season(), period)).toBe("You: every week counted.");
  });

  it("names the skipped week and takes its result off the record luck uses", () => {
    const period = seasonPeriod(season(), [week(1), week(2, T4_SAT), week(3)]);
    const story = defined(luckStory(season(), period, T(4)));
    expect(story.note).toBe("Week 2 was skipped, so it isn't counted here.");
    expect(story.lines[0]?.value).toBe("3.5");
    expect(yours(season(), period)).toBe("You: week 2 skipped.");
  });

  it("lists several skipped weeks", () => {
    const period = seasonPeriod(season(), [week(1, T4_SAT), week(2, T4_SAT), week(3)]);
    expect(defined(luckStory(season(), period, T(4))).note).toBe(
      "Weeks 1 and 2 were skipped, so they aren't counted here."
    );
    expect(yours(season(), period)).toBe("You: week 1, week 2 skipped.");
  });

  it("doesn't skip a low-games week still in progress", () => {
    const period = seasonPeriod(season(), [week(1), week(2), week(3, T4_SAT)]);
    const story = defined(luckStory(season(), period, T(4)));
    expect(story.note).toBeNull();
    expect(story.lines[0]?.value).toBe("7.0");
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
    expect(cell).toHaveAttribute("colspan", "3");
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

  it("says on a season sheet which week isn't counted", () => {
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
    expect(screen.getByTestId("luck-note")).toHaveTextContent(
      "Week 2 was skipped, so it isn't counted here."
    );
    const strip = screen.getByTestId("team-summary");
    expect(strip).toHaveClass("grid-cols-2");
    expect(
      within(strip)
        .getAllByRole("term")
        .map((term) => term.textContent)
    ).toEqual(["Standing", "All-play", "Per game", "Luck"]);
  });
});
