/**
 * @vitest-environment happy-dom
 */
import React from "react";
import { readFileSync } from "node:fs";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FreshnessProvider } from "../../../client/src/api/freshness";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseSeasonTable, parseWeekTable } from "../../../server/fantasy/league-tables";
import { AuthProvider } from "../../../client/src/lib/auth";
import LeaguePage from "../../../client/src/pages/LeaguePage";
import type { DailyStatsSource } from "../../../server/fantasy/daily-stats-source";
import { FixtureDailyStatsSource } from "../../../server/fantasy/fixture/fixture-daily-stats-source";
import { fixedClock } from "../../support/clock";
import { buildActionsReport, buildPlayersReport } from "../../support/daily-report";
import { jsonResponse } from "../../support/fetch";
import { resizeTo, START_WIDTH } from "../../support/viewport";

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(`tests/backend/fixtures/yahoo/${name}.json`, "utf8"));
}

// A Thursday: the fixture league's week, and so the Week view, depends on the weekday.
const AT = "2025-12-11T18:00:00.000Z";
const SEASON = parseSeasonTable(fixture("league-season"), AT);
const CURRENT = parseWeekTable(fixture("league-current-week"), AT);
const WEEK_1 = parseWeekTable(fixture("league-week-1"), AT, 1);
const LEAGUE_KEY = "466.l.100000";
const MY_TEAM = `${LEAGUE_KEY}.t.11`;
const LEAGUE = {
  leagueKey: LEAGUE_KEY,
  teamKey: MY_TEAM,
  name: "Test League",
  season: 2025,
  status: "active",
  syncedAt: "2026-10-08T01:00:00.000+00:00",
};
const ME = (connected = true, dailyStats = false) => ({
  user: { id: "u1", displayName: "Tester", email: null },
  yahoo: { connected },
  features: { matchupAndLeague: dailyStats, players: dailyStats, projections: false },
  access: ["agent_connector"],
  isAdmin: false,
  preferences: { selectedLeagueKey: null, selectedTeamKey: null, display: {} },
});
interface Backend {
  leagues?: unknown[];
  connected?: boolean;
  tableError?: { code: string; status: number };
  dailyStats?: boolean;
  /** Which league table paths Yahoo isn't answering right now; read on every request. */
  down?: { matches: (url: string) => boolean };
}

const fixtureSource: DailyStatsSource = new FixtureDailyStatsSource(fixedClock(AT));

/** The fixture source's answer for a daily-stats path, stamped like the server stamps it. */
async function dailyStatsAnswer(url: string): Promise<Response | null> {
  const stamp = <T extends object>(data: T) => jsonResponse({ ...data, fetchedAt: AT });
  const day = /\/teams\/([^/]+)\/days\/([\d-]+)$/.exec(url);
  if (day) {
    return stamp(await fixtureSource.getTeamDay(LEAGUE_KEY, decodeURIComponent(day[1]), day[2]));
  }
  if (url.includes("/report/")) {
    return jsonResponse(url.includes("actions") ? buildActionsReport() : buildPlayersReport());
  }
  if (url.endsWith("/weeks")) return stamp(await fixtureSource.getWeeks(LEAGUE_KEY));
  if (url.includes("/players?")) {
    return stamp(
      await fixtureSource.listPlayers(LEAGUE_KEY, {
        status: "available",
        sort: "actualRank",
        start: 0,
      })
    );
  }
  return null;
}

function startBackend(options: Backend = {}) {
  const stored = options.leagues ?? [LEAGUE];
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      requests.push(url);
      if (url === "/api/auth/me") return jsonResponse({ user: { id: "u1", username: "u" } });
      if (url === "/api/me") return jsonResponse(ME(options.connected ?? true, options.dailyStats));
      const dailyStats = await dailyStatsAnswer(url);
      if (dailyStats) return dailyStats;
      if (url === "/api/leagues") return jsonResponse({ leagues: stored });
      if (url === "/api/leagues?refresh=true") return jsonResponse({ leagues: [LEAGUE] });
      if (options.down?.matches(url)) {
        return jsonResponse({ code: "YAHOO_UNAVAILABLE", message: "x", requestId: "r" }, 503);
      }
      if (options.tableError) {
        return jsonResponse(
          { code: options.tableError.code, message: "x", requestId: "req-1" },
          options.tableError.status
        );
      }
      if (url.endsWith("/season")) return jsonResponse(SEASON);
      if (url.endsWith("/current")) return jsonResponse(CURRENT);
      if (/\/\d+$/.test(url)) return jsonResponse(WEEK_1);
      return jsonResponse({ code: "NOT_FOUND", message: "x", requestId: "r" }, 404);
    })
  );
  return requests;
}

function renderPage(path: string) {
  const location = memoryLocation({ path, record: true });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <FreshnessProvider>
        <AuthProvider>
          <Router hook={location.hook}>
            <LeaguePage />
          </Router>
        </AuthProvider>
      </FreshnessProvider>
    </QueryClientProvider>
  );
  return location;
}

// The phone layout; League on a wider screen is tested in league-board.test and the browser tests.
beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse(AT), toFake: ["Date"] });
  resizeTo(390);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resizeTo(START_WIDTH);
});

describe("LeaguePage", () => {
  it("shows no screen navigation while daily stats aren't wired", async () => {
    startBackend();
    renderPage(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);

    await screen.findAllByTestId(/^row-ranking-/);

    expect(screen.queryByRole("navigation", { name: "Screens" })).not.toBeInTheDocument();
  });

  it("opens on Matchup Today and moves between screens and days", async () => {
    startBackend({ dailyStats: true });
    const location = renderPage("/");

    const nav = await screen.findByRole("navigation", { name: "Screens" });
    expect(within(nav).getByRole("link", { name: "Matchup" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(await screen.findByTestId(`column-${MY_TEAM}`)).toHaveTextContent("A. Knoll");
    expect(location.history?.at(-1)).toBe(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/matchup/today`);
    expect(await screen.findByTestId("header-context")).toHaveTextContent(/^Week \d+ · /);

    await userEvent.click(screen.getByRole("link", { name: "Week" }));
    expect(await screen.findByTestId("period-label")).toHaveTextContent(/^Week 5 · /);
    expect(await screen.findByTestId(`column-${MY_TEAM}`)).toHaveTextContent("A. Knoll");

    await userEvent.click(within(nav).getByRole("link", { name: "Players" }));
    expect(await screen.findByTestId("players-list")).toBeInTheDocument();
    expect(
      await within(screen.getByTestId("app-header")).findByTestId("text-freshness")
    ).toBeInTheDocument();

    await userEvent.click(within(nav).getByRole("link", { name: "League" }));
    expect(await screen.findAllByTestId(/^row-ranking-/)).toHaveLength(14);
    expect(location.history?.at(-1)).toBe(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);
    expect(screen.getByLabelText("Period")).toHaveValue("season");
  });

  it("opens Report on this week, and a weighed player on My players from a desktop", async () => {
    resizeTo(1280);
    startBackend({ dailyStats: true });
    const location = renderPage("/");
    const nav = await screen.findByRole("navigation", { name: "Screens" });
    const report = `/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/report`;

    await userEvent.click(within(nav).getByRole("link", { name: "Report" }));
    expect(await screen.findByRole("region", { name: "Pickups" })).toBeInTheDocument();
    expect(location.history?.at(-1)).toBe(report);
    expect(await screen.findByTestId("header-context")).toHaveTextContent(/^Week \d+ · /);

    await userEvent.click(await screen.findByRole("button", { name: "Blake Knoll" }));
    expect(await screen.findByTestId("report-panel")).toHaveTextContent("Blake Knoll");
    expect(location.history?.at(-1)).toBe(`${report}/players`);
  });

  it("shows a deep link: the header with league, period and freshness, the period row and the rankings", async () => {
    startBackend();
    renderPage(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);

    expect(await screen.findByRole("heading", { name: "Test League" })).toBeInTheDocument();
    expect(await screen.findAllByTestId(/^row-ranking-/)).toHaveLength(14);
    const header = screen.getByTestId("app-header");
    expect(within(header).getByTestId("header-context")).toHaveTextContent("Season totals");
    expect(within(header).getByTestId("text-updated")).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Refresh from Yahoo" })).toBeInTheDocument();
    expect(screen.getByLabelText("Period")).toHaveValue("season");
    expect(screen.queryByLabelText("Viewing as")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Time period")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "How to read this" })).toBeInTheDocument();
  });

  it("names each week with its dates, the current one marked (now), newest first", async () => {
    startBackend();
    renderPage(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);
    await screen.findAllByTestId(/^row-ranking-/);

    const options = await waitFor(() => {
      const texts = within(screen.getByLabelText("Period"))
        .getAllByRole("option")
        .map((option) => option.textContent);
      expect(texts[1]).toMatch(/ \(now\)$/);
      return texts;
    });
    expect(options[0]).toBe("Season totals");
    expect(options[1]).toMatch(/^Week \d+ · \w{3} \d+–(\w{3} )?\d+ \(now\)$/);
    expect(options.at(-1)).toMatch(/^Week 1 · \w{3} \d+–(\w{3} )?\d+$/);
  });

  it("ranks against the user's team even when the link names another team", async () => {
    startBackend();
    renderPage(`/leagues/${LEAGUE_KEY}/teams/${LEAGUE_KEY}.t.3/season`);

    const rows = await screen.findAllByTestId(/^row-ranking-/);
    const mine = rows.find((row) => row.textContent?.includes("(you)"));
    expect(mine).toHaveAttribute("data-testid", `row-ranking-${MY_TEAM}`);
  });

  it("starts a first visit from the stored league and puts it in the URL", async () => {
    startBackend();
    const location = renderPage("/");

    await screen.findAllByTestId(/^row-ranking-/);

    expect(location.history?.at(-1)).toBe(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);
  });

  it("shows League as the board alone, with no view tabs", async () => {
    startBackend({ dailyStats: true });
    renderPage(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);

    expect(await screen.findByTestId("card-league-rankings")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("retries the season weeks that failed with the table, so one Try again clears the error", async () => {
    let failing: RegExp | null = /\/\d+$/;
    const requests = startBackend({
      dailyStats: true,
      down: { matches: (url) => failing?.test(url) ?? false },
    });
    renderPage(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);
    // The season table loads; the weeks behind all-play fail.
    expect(await screen.findByRole("alert")).toHaveTextContent("Yahoo isn't responding");

    failing = /\/(season|\d+)$/;
    const refresh = screen.getByRole("button", { name: "Refresh from Yahoo" });
    await userEvent.click(refresh);
    await waitFor(() => expect(refresh).toBeEnabled());
    // The table's error stands in for the weeks' one.
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    const weekCalls = () => requests.filter((url) => url === `/api/leagues/${LEAGUE_KEY}/1`).length;
    const before = weekCalls();

    failing = null;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(weekCalls()).toBe(before + 1);
    expect(screen.getByTestId(`standings-row-${MY_TEAM}`)).toBeInTheDocument();
  });

  it("loads another period when it is chosen and records it in the URL", async () => {
    const requests = startBackend();
    const location = renderPage(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);
    await screen.findAllByTestId(/^row-ranking-/);

    await userEvent.selectOptions(screen.getByLabelText("Period"), "1");

    await waitFor(() => expect(requests).toContain(`/api/leagues/${LEAGUE_KEY}/1`));
    expect(location.history?.at(-1)).toBe(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/1`);
  });

  it("has the theme switch in the header and a three-item Account menu", async () => {
    startBackend();
    renderPage(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);
    await screen.findAllByTestId(/^row-ranking-/);

    expect(screen.getByRole("button", { name: /theme/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Account" }));

    const menu = await screen.findByRole("menu", { name: "Account" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent)
    ).toEqual(["Agents", "Sign out", "Delete my data"]);
    expect(within(menu).queryByRole("button", { name: /theme/ })).not.toBeInTheDocument();
  });

  it("looks up the leagues once when none are stored", async () => {
    const requests = startBackend({ leagues: [] });
    renderPage("/");

    expect(await screen.findByRole("heading", { name: "Test League" })).toBeInTheDocument();
    expect(requests.filter((url) => url === "/api/leagues?refresh=true")).toHaveLength(1);
  });

  it("asks for a Yahoo connection when none is stored", async () => {
    startBackend({ connected: false });
    renderPage("/");

    expect(await screen.findByText("Yahoo connection required")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in with Yahoo" })).toHaveAttribute(
      "href",
      "/api/auth/yahoo"
    );
  });

  it("keeps the header and pickers and shows the reconnect prompt when Yahoo rejects the grant", async () => {
    startBackend({ tableError: { code: "YAHOO_RECONNECT_REQUIRED", status: 401 } });
    renderPage(`/leagues/${LEAGUE_KEY}/teams/${MY_TEAM}/season`);

    const alert = await screen.findByRole("alert");

    expect(within(alert).getByText("Sign in with Yahoo again")).toBeInTheDocument();
    expect(within(alert).getByText("req-1")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Test League" })).toBeInTheDocument();
  });
});
