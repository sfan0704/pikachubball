/**
 * @vitest-environment happy-dom
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Window as HappyWindow } from "happy-dom";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { TeamRow } from "@shared/domain";
import { DEFAULT_BOARD } from "@/features/league/league-board-state";
import type { Selection } from "@/features/league/selection";
import { PeriodControl } from "@/features/daily-stats/PeriodControl";
import { ScoreCard } from "@/features/daily-stats/ScoreCard";

const TODAY = "2026-11-11";
const WEEKS = [
  { week: 1, start: "2026-10-12", end: "2026-10-18" },
  { week: 2, start: "2026-10-19", end: "2026-10-25" },
  { week: 3, start: "2026-10-26", end: "2026-11-01" },
  { week: 4, start: "2026-11-02", end: "2026-11-08" },
  { week: 5, start: "2026-11-09", end: "2026-11-15" },
  { week: 6, start: "2026-11-16", end: "2026-11-22" },
];
const BASE = "/leagues/466.l.1/teams/466.l.1.t.3/matchup";
const START_WIDTH = window.innerWidth;

function resizeTo(width: number) {
  act(() => {
    (window as unknown as HappyWindow).happyDOM.setViewport({ width });
  });
}

function matchup(overrides: Partial<Selection>): Selection {
  return {
    leagueKey: "466.l.1",
    teamKey: "466.l.1.t.3",
    screen: "matchup",
    scope: "current",
    day: "today",
    opponent: null,
    board: DEFAULT_BOARD,
    analytics: "daily",
    ...overrides,
  };
}

function renderControl(selection: Selection) {
  const location = memoryLocation({ path: "/", record: true });
  render(
    <Router hook={location.hook} searchHook={location.searchHook}>
      <PeriodControl selection={selection} weeks={WEEKS} today={TODAY} />
    </Router>
  );
  return location;
}

const hrefOf = (name: string) => screen.getByRole("link", { name }).getAttribute("href");

describe("the period control", () => {
  afterEach(() => resizeTo(START_WIDTH));

  it("explains games played behind the ⓘ", async () => {
    renderControl(matchup({}));
    await userEvent.setup().click(screen.getByRole("button", { name: "How to read this" }));
    const dialog = screen.getByRole("dialog", { name: "How to read Matchup" });
    expect(within(dialog).getByText("Games played")).toBeInTheDocument();
    expect(within(dialog).getByText(/Only players in a starting slot count/)).toBeInTheDocument();
  });

  it("on Today steps back to yesterday's date, not forward, and offers no way back", () => {
    renderControl(matchup({}));
    expect(screen.getByTestId("period-label")).toHaveTextContent("Today");
    expect(hrefOf("Previous day")).toBe(`${BASE}/day/2026-11-10`);
    expect(screen.queryByRole("link", { name: "Next day" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Today" })).not.toBeInTheDocument();
    const bar = screen.getByRole("navigation", { name: "Day or week" });
    expect(within(bar).getByRole("link", { name: "Day" })).toHaveAttribute("aria-current", "page");
    expect(within(bar).getByRole("link", { name: "Week" })).toHaveAttribute("href", `${BASE}/week`);
  });

  it("on a past day keeps the picked opponent in every link and offers Today", () => {
    renderControl(matchup({ day: "2026-11-05", opponent: "466.l.1.t.8" }));
    expect(screen.getByTestId("period-label")).toHaveTextContent("Thu, Nov 5");
    expect(hrefOf("Previous day")).toBe(`${BASE}/day/2026-11-04?vs=466.l.1.t.8`);
    expect(hrefOf("Next day")).toBe(`${BASE}/day/2026-11-06?vs=466.l.1.t.8`);
    expect(hrefOf("Today")).toBe(`${BASE}/today?vs=466.l.1.t.8`);
    // Week opens the week holding the day.
    expect(hrefOf("Week")).toBe(`${BASE}/week/4?vs=466.l.1.t.8`);
  });

  it("names yesterday as such and steps forward to Today", () => {
    renderControl(matchup({ day: "yesterday" }));
    expect(screen.getByTestId("period-label")).toHaveTextContent("Yesterday · Nov 10");
    expect(hrefOf("Next day")).toBe(`${BASE}/today`);
  });

  it("on the season's first day can't step back", () => {
    renderControl(matchup({ day: "2026-10-12" }));
    expect(screen.queryByRole("link", { name: "Previous day" })).not.toBeInTheDocument();
  });

  it("on a past week steps between weeks and offers This week", () => {
    renderControl(matchup({ day: "week", scope: 4 }));
    expect(screen.getByTestId("period-label")).toHaveTextContent("Week 4 · Nov 2–8");
    expect(hrefOf("Previous week")).toBe(`${BASE}/week/3`);
    expect(hrefOf("Next week")).toBe(`${BASE}/week`);
    expect(hrefOf("This week")).toBe(`${BASE}/week`);
    expect(hrefOf("Day")).toBe(`${BASE}/today`);
  });

  it("on this week can't step forward and offers no way back", () => {
    renderControl(matchup({ day: "week" }));
    expect(screen.queryByRole("link", { name: "Next week" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "This week" })).not.toBeInTheDocument();
  });

  it("names a week that isn't in the league", () => {
    renderControl(matchup({ day: "week", scope: 30 }));
    expect(screen.getByTestId("period-label")).toHaveTextContent("Pick a week");
    expect(screen.queryByRole("link", { name: "Previous week" })).not.toBeInTheDocument();
  });

  it("picks any week or day from a sheet on a phone, and closes on picking", async () => {
    resizeTo(390);
    const location = renderControl(matchup({ day: "2026-11-05" }));
    await userEvent.click(screen.getByTestId("period-label"));
    const picker = await screen.findByRole("dialog", { name: "Go to a day or week" });
    const weeks = within(picker).getAllByRole("link", { name: /^Week \d/ });
    expect(weeks.map((link) => link.textContent)).toEqual([
      "Week 5 · Nov 9–15This week",
      "Week 4 · Nov 2–8",
      "Week 3 · Oct 26–Nov 1",
      "Week 2 · Oct 19–25",
      "Week 1 · Oct 12–18",
    ]);
    // The shown day's week starts open, with the day marked.
    expect(within(picker).getByRole("link", { name: "Thu, Nov 5" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    await userEvent.click(within(picker).getByRole("button", { name: "Days in week 5" }));
    expect(within(picker).getByRole("link", { name: "Today, Nov 11" })).toHaveAttribute(
      "href",
      `${BASE}/today`
    );
    await userEvent.click(within(picker).getByRole("button", { name: "Days in week 4" }));
    expect(within(picker).queryByRole("link", { name: "Thu, Nov 5" })).not.toBeInTheDocument();
    await userEvent.click(within(picker).getByRole("link", { name: "Week 2 · Oct 19–25" }));
    expect(location.history?.at(-1)).toBe(`${BASE}/week/2`);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens the picker as a popover from md, which Escape closes", async () => {
    resizeTo(1280);
    renderControl(matchup({ day: "week", scope: 4 }));
    await userEvent.click(screen.getByTestId("period-label"));
    const picker = await screen.findByRole("dialog", { name: "Go to a day or week" });
    expect(within(picker).getByRole("link", { name: "Week 4 · Nov 2–8" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

function team(n: number): TeamRow {
  return { teamKey: `466.l.1.t.${n}`, teamName: `Team ${n}` } as TeamRow;
}

describe("the opponent control", () => {
  afterEach(() => resizeTo(START_WIDTH));

  function renderCard(opponent: number, onPickOpponent = vi.fn()) {
    render(
      <ScoreCard
        me={{ ...team(3), games: null }}
        opponent={{ ...team(opponent), games: null }}
        others={[team(1), team(2), team(8)]}
        realOpponentKey="466.l.1.t.8"
        score={{ wins: 5, losses: 3, ties: 1, unavailable: 0, complete: true }}
        onPickOpponent={onPickOpponent}
      />
    );
    return onPickOpponent;
  }

  it("lists Yahoo's opponent first, marked, and picks another team", async () => {
    resizeTo(390);
    const onPick = renderCard(8);
    expect(screen.queryByTestId("not-your-matchup")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "vs Team 8. Pick another team" }));
    const list = await screen.findByRole("dialog", { name: "Compare with" });
    const teams = within(list).getAllByRole("button", { name: /^Team/ });
    expect(teams.map((button) => button.textContent)).toEqual([
      "Team 8Your matchup",
      "Team 1",
      "Team 2",
    ]);
    expect(teams[0]).toHaveAttribute("aria-current", "true");
    await userEvent.click(teams[2]);
    expect(onPick).toHaveBeenCalledWith("466.l.1.t.2");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says when the team shown isn't Yahoo's opponent", () => {
    renderCard(2);
    expect(screen.getByTestId("not-your-matchup")).toHaveTextContent("Not your matchup");
  });
});
