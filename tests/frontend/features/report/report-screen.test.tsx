/**
 * @vitest-environment happy-dom
 */
import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionsReport, PlayersReport } from "../../../../shared/api/daily-report";
import { FreshnessProvider } from "../../../../client/src/api/freshness";
import type { AnalyticsView } from "../../../../client/src/features/league/screens";
import { DEFAULT_BOARD } from "../../../../client/src/features/league/league-board-state";
import { AnalyticsScreen } from "../../../../client/src/features/report/AnalyticsScreen";
import { EIGHT_CATEGORIES, TEN_CATEGORIES } from "../../../support/builders";
import {
  buildActionsReport,
  buildPlayersReport,
  buildRanking,
  REPORT_FETCHED_AT,
} from "../../../support/daily-report";
import { jsonResponse } from "../../../support/fetch";
import { resizeTo, START_WIDTH } from "../../../support/viewport";

const LEAGUE = "466.l.100000";
const requests: string[] = [];
let actions: ActionsReport;
let mine: PlayersReport;
let theirs: PlayersReport;
/** The punts each league's team has on the server; a missing one was never chosen. */
const saved = new Map<string, readonly string[]>();
/** How many of the next requests for punts fail. */
let puntsFailures = 0;
/** How many of the next requests Yahoo fails. */
let failures = 0;

async function answerPunts(url: string, init?: RequestInit): Promise<Response> {
  if (puntsFailures > 0) {
    puntsFailures -= 1;
    return jsonResponse({ code: "INTERNAL_ERROR", message: "No database", requestId: "r" }, 500);
  }
  const [, league, team] = /leagues\/([^/]+)\/teams\/([^/]+)\/punts$/.exec(url) ?? [];
  expect(team).toBe(`${league}.t.11`);
  if (init?.method === "PUT") {
    saved.set(league, (JSON.parse(String(init.body)) as { statIds: string[] }).statIds);
  }
  return jsonResponse({ statIds: saved.get(league) ?? null });
}

async function answer(url: string, init?: RequestInit): Promise<Response> {
  if (url.endsWith("/punts")) {
    return answerPunts(url, init);
  }
  const path = url.slice(url.indexOf("/report/") + "/report/".length);
  requests.push(path);
  if (failures > 0) {
    failures -= 1;
    return jsonResponse({ code: "UPSTREAM_ERROR", message: "Yahoo failed", requestId: "r" }, 502);
  }
  if (path.startsWith("actions")) {
    return jsonResponse(actions);
  }
  return jsonResponse(path === "my_players" ? mine : theirs);
}

function show(analytics: AnalyticsView = "daily", leagueKey = LEAGUE) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FreshnessProvider>
        <Router hook={memoryLocation({ path: "/" }).hook}>
          <AnalyticsScreen
            selection={{
              leagueKey,
              teamKey: `${leagueKey}.t.11`,
              screen: "analytics",
              scope: "current",
              day: "today",
              opponent: null,
              board: DEFAULT_BOARD,
              analytics,
            }}
            onPickLeague={vi.fn()}
          />
        </Router>
      </FreshnessProvider>
    </QueryClientProvider>
  );
}

const showWeekly = (leagueKey = LEAGUE) => show("weekly", leagueKey);
const savePunts = (punts: readonly string[], leagueKey = LEAGUE) => saved.set(leagueKey, punts);
const card = (name: string) => screen.findByRole("region", { name });

beforeEach(() => {
  resizeTo(390);
  saved.clear();
  puntsFailures = 0;
  requests.length = 0;
  failures = 0;
  actions = buildActionsReport();
  mine = buildPlayersReport();
  theirs = buildPlayersReport({ team: { teamKey: `${LEAGUE}.t.8`, teamName: "Team 8" } });
  vi.useFakeTimers({ now: Date.parse(REPORT_FETCHED_AT), toFake: ["Date"] });
  vi.stubGlobal("fetch", vi.fn(answer));
});

afterEach(() => {
  resizeTo(START_WIDTH);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Analytics, the two views", () => {
  it("opens on the daily recap, reads only what it shows, and links to the weekly outlook", async () => {
    show();
    expect(await screen.findByTestId("last-night-mine")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Available players" })).toBeNull();
    expect([...requests].sort()).toEqual(["my_players", "opponent_players"]);

    const views = within(screen.getByTestId("analytics-views"));
    expect(views.getByRole("link", { name: "Daily recap" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(views.getByRole("link", { name: "Weekly outlook" })).toHaveAttribute(
      "href",
      `/leagues/${LEAGUE}/teams/${LEAGUE}.t.11/analytics/weekly`
    );
  });

  it("reads only the week for the weekly outlook", async () => {
    savePunts([]);
    showWeekly();
    expect(await screen.findByTestId("available-players")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Last night" })).toBeNull();
    expect(requests.every((path) => path.startsWith("actions"))).toBe(true);
  });
});

describe("Analytics, weekly outlook", () => {
  it("says in one line what is in play, and the games and adds left", async () => {
    showWeekly();
    expect(await screen.findByTestId("week-line")).toHaveTextContent(
      "8 categories are still in play. REB looks settled.19 games left (Team 8: 16)2 adds left (Team 8: 4)"
    );
  });

  it("shows a dash, never 0, for adds and games Yahoo doesn't give", async () => {
    const { score } = buildActionsReport();
    actions = buildActionsReport({
      score: { ...score, team: { ...score.team, games: null } },
      addsLeft: { mine: { thisWeek: { value: null } }, theirs: null },
    });
    showWeekly();
    expect(await screen.findByTestId("week-line")).toHaveTextContent(
      "— games left (Team 8: 16)— adds left (Team 8: —)"
    );
  });

  it("sorts nobody until punts are chosen", async () => {
    const user = userEvent.setup();
    showWeekly();

    const pickups = within(await card("Available players"));
    expect(pickups.queryByTestId("available-players")).toBeNull();

    await user.click(pickups.getByRole("button", { name: "Choose your punts" }));
    const picker = within(await screen.findByRole("dialog", { name: "Your punts" }));
    expect(picker.getByText("Saved to your account for this team.")).toBeInTheDocument();
    expect(picker.getByRole("button", { name: "Pick a category" })).toBeDisabled();
    await user.click(picker.getByRole("button", { name: "TO" }));
    await user.click(picker.getByRole("button", { name: "FG%" }));
    await user.click(picker.getByRole("button", { name: "PTS" }));
    await user.click(picker.getByRole("button", { name: "PTS" }));
    await user.click(picker.getByRole("button", { name: "Punt FG%, TO" }));

    expect(await pickups.findByTestId("available-players")).toBeInTheDocument();
    expect(requests).toContain("actions?punts=5%2C19");
    expect(pickups.getByTestId("punts-button")).toHaveTextContent("Punting FG%, TO");
    expect(saved.get(LEAGUE)).toEqual(["5", "19"]);
  });

  it("shows no old list while new punts load", async () => {
    const user = userEvent.setup();
    savePunts([]);
    showWeekly();
    const pickups = within(await card("Available players"));
    await pickups.findByTestId("available-players");
    let finish: () => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/punts")) {
          return answer(url, init);
        }
        await new Promise<void>((resolve) => (finish = resolve));
        return answer(url);
      })
    );

    await user.click(pickups.getByRole("button", { name: "No punts" }));
    const picker = within(await screen.findByRole("dialog", { name: "Your punts" }));
    await user.click(picker.getByRole("button", { name: "TO" }));
    await user.click(picker.getByRole("button", { name: "Punt TO" }));

    expect(pickups.queryByTestId("available-players")).toBeNull();
    expect(screen.getByTestId("week-line")).toBeVisible();
    finish();
    expect(await pickups.findByTestId("available-players")).toBeInTheDocument();
  });

  it("opens with the saved punts, reading the rankings once", async () => {
    savePunts(["5", "19"]);
    showWeekly();
    await screen.findByTestId("available-players");
    expect(requests.filter((path) => path.startsWith("actions"))).toEqual(["actions?punts=5%2C19"]);
  });

  it("says when punts couldn't be saved, ranks by them for this visit, and saves on a retry", async () => {
    const user = userEvent.setup();
    savePunts(["19"]);
    showWeekly();
    await user.click(await screen.findByTestId("punts-button"));
    const picker = within(await screen.findByRole("dialog", { name: "Your punts" }));
    await user.click(picker.getByRole("button", { name: "FG%" }));
    puntsFailures = 1;
    await user.click(picker.getByRole("button", { name: "Punt FG%, TO" }));

    expect(await picker.findByRole("alert")).toHaveTextContent("Your punts weren't saved.");
    expect(saved.get(LEAGUE)).toEqual(["19"]);
    await waitFor(() => expect(requests).toContain("actions?punts=5%2C19"));

    await user.click(picker.getByRole("button", { name: "Punt FG%, TO" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saved.get(LEAGUE)).toEqual(["5", "19"]);
    expect(screen.getByTestId("punts-button")).toHaveTextContent("Punting FG%, TO");
  });

  it("shows an error, not an unranked report, when the saved punts can't be read", async () => {
    const user = userEvent.setup();
    savePunts(["19"]);
    puntsFailures = 1;
    showWeekly();
    const retry = await screen.findByRole("button", { name: /Try again/ });
    expect(requests.filter((path) => path.startsWith("actions"))).toEqual([]);
    await user.click(retry);
    expect(await screen.findByTestId("punts-button")).toHaveTextContent("Punting TO");
  });

  it("remembers punts for each league on its own", async () => {
    const user = userEvent.setup();
    savePunts(["19"]);
    const { unmount } = showWeekly();
    expect(await screen.findByTestId("punts-button")).toHaveTextContent("Punting TO");
    unmount();

    const other = showWeekly("466.l.200000");
    const pickups = within(await card("Available players"));
    await user.click(pickups.getByRole("button", { name: "Choose your punts" }));
    await user.click(await screen.findByRole("button", { name: "No punts" }));
    expect(await pickups.findByTestId("punts-button")).toHaveTextContent("No punts");
    expect(await pickups.findByTestId("available-players")).toBeInTheDocument();
    other.unmount();

    showWeekly();
    expect(await screen.findByTestId("punts-button")).toHaveTextContent("Punting TO");
  });

  it("lists 5 players, then all of them, with the days that fit and waivers", async () => {
    const user = userEvent.setup();
    savePunts(["19"]);
    showWeekly();

    const pickups = within(await card("Available players"));
    const rows = within(await pickups.findByTestId("available-players")).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("3 fit");
    expect(rows[0]).toHaveTextContent("48% rostered");
    expect(within(rows[0]).getByText("Wed: fits")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Thu: doesn't fit")).toBeInTheDocument();
    expect(within(rows[0]).getByText(", punted")).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent("Clears Thu");
    expect(within(rows[3]).getByTestId("injury-tag")).toHaveTextContent("DTD");
    expect(pickups.getByTestId("open-slots")).toHaveTextContent("Wed1Thu4Fri0Sat3Sun2");
    expect(pickups.getByTestId("report-pool")).toHaveTextContent("312 available players read.");

    await user.click(pickups.getByRole("button", { name: "Show all 20" }));
    expect(within(pickups.getByTestId("available-players")).getAllByRole("listitem")).toHaveLength(
      20
    );
    expect(pickups.queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("lists the rest of the season without open slots, 8 of them on a desktop", async () => {
    resizeTo(1280);
    const user = userEvent.setup();
    savePunts([]);
    showWeekly();

    const pickups = within(await card("Available players"));
    await user.click(await pickups.findByRole("button", { name: "Rest of season" }));
    const rows = within(pickups.getByTestId("available-players")).getAllByRole("listitem");
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent("Rowan Rivers 1");
    expect(rows[0]).not.toHaveTextContent("fit");
    expect(pickups.queryByTestId("open-slots")).toBeNull();
  });

  it("ranks nobody for this week without open slots, says so, and still sorts the season", async () => {
    const user = userEvent.setup();
    savePunts([]);
    actions = buildActionsReport({
      openLineupSlots: { days: null },
      availableThisWeek: {
        ...buildRanking(0, buildActionsReport().categories, true),
        playersUnranked: { "open-slot-games-unknown": 248 },
      },
    });
    showWeekly();

    const pickups = within(await card("Available players"));
    expect(await pickups.findByText("Open slots not checked.")).toBeInTheDocument();
    expect(pickups.queryByTestId("available-players")).toBeNull();
    expect(pickups.queryByTestId("report-pool")).toBeNull();
    await user.click(pickups.getByRole("button", { name: "Rest of season" }));
    expect(pickups.getByTestId("available-players")).toBeInTheDocument();
  });

  it("says when a ranking is empty, and warns when Yahoo's player list was cut short", async () => {
    const user = userEvent.setup();
    savePunts([]);
    const { categories } = buildActionsReport();
    actions = buildActionsReport({
      pool: { playersRead: 50, complete: false },
      availableThisWeek: buildRanking(0, categories, true),
      availableThisSeason: buildRanking(0, categories, false),
    });
    showWeekly();

    const pickups = within(await card("Available players"));
    expect(await pickups.findByText("Not every player was read.")).toBeInTheDocument();
    expect(
      pickups.getByText("No available player has a game that fits your open slots.")
    ).toBeInTheDocument();
    await user.click(pickups.getByRole("button", { name: "Rest of season" }));
    expect(pickups.getByText("No available player can be rated.")).toBeInTheDocument();
  });

  it("keeps the available players in a week without an opponent", async () => {
    savePunts([]);
    const { score } = buildActionsReport();
    actions = buildActionsReport({ score: { ...score, opponent: null }, categoriesInPlay: null });
    showWeekly();

    expect(await screen.findByText("Your team has no matchup this week.")).toBeVisible();
    expect(await screen.findByTestId("available-players")).toBeVisible();
  });

  it.each([
    ["eight categories, one a ratio", EIGHT_CATEGORIES],
    ["ten categories", TEN_CATEGORIES],
  ])("shows every category of a league with %s", async (_name, categories) => {
    savePunts([]);
    actions = buildActionsReport({ categories: [...categories] });
    showWeekly();

    const [row] = within(await screen.findByTestId("available-players")).getAllByRole("listitem");
    expect(within(row).getAllByRole("term")).toHaveLength(categories.length);
  });
});

describe("Analytics, daily recap", () => {
  it("has a line for each player who stands out or missed a game, and one for the rest", async () => {
    show();

    const rows = [...(await screen.findByTestId("last-night-mine")).children];
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Blake Knoll.*DTD.*Minutes up · 29 min, normally 18$/),
      "Casey KnollBlowout · 21 min, normally 32",
      "Devon Knoll31 PTS, normally 17.4Hot shooting · FG%, 3PM and PTS up over 14 days",
      "Emery KnollNo cause found · 24 min, normally 31",
      "Finley Knoll4 BLK, normally 0.63/20 FG, normally .472",
      expect.stringMatching(/^Gray Knoll.*O.*KneeDid not play$/),
    ]);
    expect(await card("Your players")).toHaveTextContent("2 others played, with nothing unusual.");
    const lastNight = await card("Last night");
    expect(lastNight).toHaveTextContent("Tue, Nov 10");
    expect(await card("Team 8, your opponent")).toHaveTextContent("Casey Knoll");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("opens a player's game, form and checks in a sheet, and returns to the name", async () => {
    const user = userEvent.setup();
    show();
    const name = await within(await card("Your players")).findByRole("button", {
      name: "Casey Knoll",
    });
    await user.click(name);

    const sheet = within(await screen.findByRole("dialog", { name: "Casey Knoll" }));
    expect(sheet.getByTestId("report-form")).toHaveTextContent("Last 14 days6 GP");
    expect(sheet.getByRole("row", { name: /^FG%/ })).toHaveTextContent("FG%.300 6/20.490.472");
    expect(sheet.getByRole("row", { name: /^MIN/ })).toHaveTextContent("MIN2132.130.8");
    expect(sheet.getByTestId("report-checks")).toHaveTextContent("Stat nightNo");
    expect(sheet.getByTestId("report-checks")).toHaveTextContent("BlowoutYes27-point game");
    expect(sheet.getByTestId("report-checks")).toHaveTextContent("TeammatesNot checked");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(name).toHaveFocus();
  });

  it("shows only the user's team in a week without an opponent", async () => {
    theirs = buildPlayersReport({ team: null, players: [], notPlayed: [] });
    show();
    expect(await card("Your players")).toBeVisible();
    await waitFor(() => expect(requests).toContain("opponent_players"));
    expect(screen.queryByTestId("last-night-theirs")).toBeNull();
  });

  it("says when the day isn't yesterday, or counted in last week's matchup", async () => {
    mine = buildPlayersReport({ yesterday: "no-games", inCurrentWeek: false });
    show();
    const lines = await screen.findAllByRole("note");
    expect(lines.map((line) => line.textContent)).toEqual([
      "No NBA games yesterday. This is the last day with finished games.",
      "Last week's matchup. These games counted there, not in this week's.",
    ]);
    expect(await card("Last games")).toBeVisible();
  });

  it("shows missing minutes as unknown, and says when nobody had a game", async () => {
    const [, player] = buildPlayersReport().players;
    const blowout = {
      result: "not-checked" as const,
      numbers: { margin: null, normalMinutes: null },
    };
    mine = buildPlayersReport({
      players: [
        {
          ...player,
          line: { game: null, minutes: { value: null }, stats: {} },
          findings: { ...player.findings, blowout },
        },
      ],
      notPlayed: [],
    });
    theirs = buildPlayersReport({
      team: { teamKey: `${LEAGUE}.t.8`, teamName: "Team 8" },
      players: [],
      notPlayed: [],
    });
    show();
    const [row] = within(await screen.findByTestId("last-night-mine")).getAllByRole("listitem");
    expect(row).toHaveTextContent(/— min$/);
    expect(await card("Team 8, your opponent")).toHaveTextContent("Nobody had a game.");

    await userEvent.setup().click(within(row).getByRole("button", { name: "Blake Knoll" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Blake Knoll" }));
    expect(sheet.getByRole("row", { name: /^MIN/ })).toHaveTextContent("MIN—32.130.8");
    expect(sheet.getByRole("row", { name: /^FG%/ })).toHaveTextContent("FG%—.490.472");
    expect(sheet.getByTestId("report-checks")).toHaveTextContent("The final score is missing");
  });

  it("keeps the rest of the page when only the opponent can't be read", async () => {
    const user = userEvent.setup();
    const answerAll = vi.fn(answer);
    let broken = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) =>
        broken && url.endsWith("opponent_players")
          ? jsonResponse({ code: "UPSTREAM_ERROR", message: "Yahoo", requestId: "r" }, 502)
          : answerAll(url, init)
      )
    );
    show();
    const retry = await screen.findByRole("button", { name: /Try again/ });
    expect(await card("Your players")).toBeVisible();
    broken = false;
    await user.click(retry);
    expect(await card("Team 8, your opponent")).toBeVisible();
  });
});

describe("Analytics without data", () => {
  it.each([
    ["season-not-started", "The season hasn't started"],
    ["season-finished", "The season is over"],
    ["no-finished-games", "No finished games"],
  ] as const)("replaces the report with a message: %s", async (status, title) => {
    actions = { status, fetchedAt: REPORT_FETCHED_AT };
    mine = { status, fetchedAt: REPORT_FETCHED_AT };
    theirs = { status, fetchedAt: REPORT_FETCHED_AT };
    const daily = show();
    expect(await screen.findByRole("heading", { name: title })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Last night" })).toBeNull();
    daily.unmount();

    showWeekly();
    expect(await screen.findByRole("heading", { name: title })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Available players" })).toBeNull();
  });

  it("shows the app's error with Try again when Yahoo fails, and recovers", async () => {
    const user = userEvent.setup();
    failures = 2;
    show();
    await user.click(await screen.findByRole("button", { name: /Try again/ }));
    expect(await screen.findByTestId("last-night-mine")).toBeInTheDocument();
  });
});
