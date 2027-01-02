/**
 * @vitest-environment happy-dom
 */
import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playerListQuerySchema, statPeriodSchema } from "../../../shared/api/daily-stats";
import type { UserLeague } from "../../../shared/api/leagues";
import type { DailyStatsSource } from "../../../server/fantasy/daily-stats-source";
import { FixtureDailyStatsSource } from "../../../server/fantasy/fixture/fixture-daily-stats-source";
import { FreshnessProvider } from "../../../client/src/api/freshness";
import { LeagueView } from "../../../client/src/features/league/LeagueView";
import { DEFAULT_BOARD } from "../../../client/src/features/league/league-board-state";
import type { Selection } from "../../../client/src/features/league/selection";
import { fixedClock } from "../../support/clock";
import { jsonResponse } from "../../support/fetch";
import { resizeTo, START_WIDTH } from "../../support/viewport";
import { buildLeagueSettings, buildTeamTable } from "../../support/builders";

const LEAGUE_A = "466.l.100000";
const LEAGUE_B = "466.l.100006";
// 3 pm Eastern on Wednesday, Nov 11.
const AT = "2026-11-11T20:00:00.000Z";
const source: DailyStatsSource = new FixtureDailyStatsSource(fixedClock(AT));

function league(leagueKey: string): UserLeague {
  return {
    leagueKey,
    teamKey: `${leagueKey}.t.1`,
    name: `League ${leagueKey}`,
    season: 2026,
    status: "active",
    syncedAt: AT,
  };
}

function selection(leagueKey: string): Selection {
  return {
    leagueKey,
    teamKey: `${leagueKey}.t.1`,
    screen: "players",
    scope: "current",
    day: "today",
    opponent: null,
    board: DEFAULT_BOARD,
    analytics: "daily",
  };
}

async function answer(url: string): Promise<object> {
  const { pathname, searchParams } = new URL(url, "http://app.test");
  const match = /^\/api\/leagues\/([^/]+)(\/.*)$/.exec(decodeURIComponent(pathname));
  if (!match) {
    throw new Error(`unexpected request ${url}`);
  }
  const [, leagueKey, path] = match;
  const players = searchParams.get("players")?.split(",") ?? [];
  const stats = /^\/player-stats\/(\w+)$/.exec(path);
  const body =
    path === "/current"
      ? buildTeamTable([{}], { settings: buildLeagueSettings({ leagueKey }) })
      : stats
        ? await source.getPlayerStats(leagueKey, statPeriodSchema.parse(stats[1]), players)
        : path === "/players"
          ? await source.listPlayers(
              leagueKey,
              playerListQuerySchema.parse(Object.fromEntries(searchParams))
            )
          : path === "/schedule"
            ? await source.getSchedule(leagueKey)
            : path === "/games"
              ? await source.getGameLogs(leagueKey, players)
              : await source.getWeeks(leagueKey);
  return { ...body, fetchedAt: AT };
}

function view(leagueKey: string) {
  return (
    <LeagueView
      selection={selection(leagueKey)}
      leagues={[league(LEAGUE_A), league(LEAGUE_B)]}
      league={league(leagueKey)}
      screens={["players", "league"]}
      onSelect={vi.fn()}
      onPickLeague={vi.fn()}
    />
  );
}

beforeEach(() => {
  resizeTo(900);
  vi.useFakeTimers({ now: Date.parse(AT), toFake: ["Date"] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => jsonResponse(await answer(url)))
  );
});

afterEach(() => {
  resizeTo(START_WIDTH);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("switching leagues", () => {
  it("resets the Players page and picked player, and switching back resurrects neither", async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <FreshnessProvider>{view(LEAGUE_A)}</FreshnessProvider>
      </QueryClientProvider>
    );
    await screen.findByTestId("players-list", {}, { timeout: 15000 });
    expect(screen.getByTestId("players-range")).toHaveTextContent("Players 1–25");

    await user.click(screen.getByRole("button", { name: "Next 25" }));
    await waitFor(() =>
      expect(screen.getByTestId("players-range")).toHaveTextContent("Players 26–44")
    );
    const rows = within(
      await screen.findByTestId("players-list", {}, { timeout: 15000 })
    ).getAllByRole("listitem");
    const first = within(rows[0]).getAllByRole("button")[0];
    await user.click(first);
    expect(await screen.findByRole("dialog", {}, { timeout: 15000 })).toBeInTheDocument();

    rerender(
      <QueryClientProvider client={client}>
        <FreshnessProvider>{view(LEAGUE_B)}</FreshnessProvider>
      </QueryClientProvider>
    );
    await waitFor(() =>
      expect(screen.getByTestId("players-range")).toHaveTextContent("Players 1–25")
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(
      <QueryClientProvider client={client}>
        <FreshnessProvider>{view(LEAGUE_A)}</FreshnessProvider>
      </QueryClientProvider>
    );
    await waitFor(() =>
      expect(screen.getByTestId("players-range")).toHaveTextContent("Players 1–25")
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
