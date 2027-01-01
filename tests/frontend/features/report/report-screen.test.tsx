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
  buildSeasonRanking,
  buildWeekRanking,
  limited,
  REPORT_FETCHED_AT,
  withoutOrder,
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
    expect(screen.queryByRole("region", { name: "You" })).toBeNull();
    expect(requests.every((path) => path.startsWith("actions"))).toBe(true);
  });
});

describe("Analytics, weekly outlook", () => {
  it("splits the diff into its causes, and says where it is heading", async () => {
    showWeekly();
    const table = within(await screen.findByTestId("week-diff"));
    expect(screen.getByTestId("report-coverage")).toHaveTextContent(
      "Week so far Includes 3 live games"
    );
    expect(await card("Diff vs Team 8")).toHaveTextContent("Score now4–5–0");
    expect(await card("Diff vs Team 8")).toHaveTextContent("Predicted final5–2–2");
    const points = (row: RegExp) =>
      within(table.getByRole("row", { name: row })).getAllByRole("cell")[3].textContent;
    expect([
      points(/^Total diff/),
      points(/^Games played.*14 vs 19/),
      points(/^Player perf/),
      points(/^Games left.*19 vs 16/),
      points(/^Final diff/),
    ]).toEqual(["−38, behind", "−62", "+24", "+45", "+7, ahead"]);
    expect(table.getByRole("row", { name: /^Final diff/ })).toHaveTextContent(
      "+21, ahead, likely decided0, level"
    );
  });

  it("shows a dash, never 0, for adds Yahoo doesn't give", async () => {
    savePunts([]);
    actions = buildActionsReport({
      availableThisWeek: withoutOrder("limit-unreadable"),
      addsLeft: {
        mine: {
          thisWeek: { kind: "unreadable", reason: "cap-missing" },
          thisSeason: { kind: "unlimited" },
        },
        theirs: null,
      },
    });
    showWeekly();
    const pickups = within(await card("Available players"));
    expect(await pickups.findByText("Add limit not read.")).toBeVisible();
    expect(pickups.queryByTestId("adds-left")).toBeNull();
    await userEvent.setup().click(pickups.getByRole("button", { name: "Rest of season" }));
    expect(pickups.getByTestId("adds-left").textContent).toBe("— adds left this week");
    expect(pickups.getByTestId("available-players")).toBeInTheDocument();
  });

  it("sorts nobody until punts are chosen", async () => {
    const user = userEvent.setup();
    showWeekly();

    const pickups = within(await card("Available players"));
    expect(pickups.queryByTestId("available-players")).toBeNull();

    await user.click(pickups.getByRole("button", { name: "Choose your punts" }));
    const picker = within(await screen.findByRole("dialog", { name: "Your punts" }));
    expect(
      picker.getByText("Saved to your account for this team. Your agents use these too.")
    ).toBeInTheDocument();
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
    expect(screen.getByTestId("week-diff")).toBeVisible();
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

  it("lists 8 players, then all of them, with their averages, the days that fit and waivers", async () => {
    const user = userEvent.setup();
    savePunts(["19"]);
    showWeekly();

    const pickups = within(await card("Available players"));
    const table = within(await pickups.findByTestId("available-players"));
    // The first two rows are the headings and the chances.
    const [, chances, ...rows] = table.getAllByRole("row");
    expect(chances).toHaveTextContent(/^Chance now41%54%35%62%99%58%92%>99%–$/);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent("Quinn Rivers 1");
    expect(rows[0]).toHaveTextContent("Counts Wed, Fri. Fits, but not counted, Sun.");
    expect(rows[0]).toHaveTextContent(".47.811.817.4");
    expect(table.getByText("Season averages")).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent("Clears waivers Thu.");
    expect(table.getByRole("columnheader", { name: /^TO ?, punted$/ })).toBeInTheDocument();
    expect(pickups.getByTestId("open-slots")).toHaveTextContent("Wed1Thu4Fri0Sat3Sun2");
    expect(pickups.getByTestId("adds-left")).toHaveTextContent("2 adds left this week (Team 8: 4)");

    await user.click(pickups.getByRole("button", { name: "Show all 20" }));
    expect(table.getAllByRole("row")).toHaveLength(22);
    expect(pickups.queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("lists the rest of the season without days, with injuries and waivers", async () => {
    const user = userEvent.setup();
    savePunts([]);
    const season = buildSeasonRanking(20);
    const [first, ...others] = season.players;
    const unread = { ...first, averages: { ...first.averages, "12": { value: null } } };
    actions = buildActionsReport({
      availableThisSeason: { ...season, players: [unread, ...others] },
    });
    showWeekly();

    const pickups = within(await card("Available players"));
    await user.click(await pickups.findByRole("button", { name: "Rest of season" }));
    const rows = within(pickups.getByTestId("available-players")).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("Rowan Rivers 1");
    // An unknown average is never a 0.
    expect(within(rows[0]).getAllByRole("cell")[3]).toHaveTextContent("—");
    expect(rows[2]).toHaveTextContent("clears Thu");
    expect(within(rows[3]).getByTestId("injury-tag")).toHaveTextContent("DTD");
    expect(pickups.queryByTestId("open-slots")).toBeNull();
  });

  it("counts the games that fit when the days are too many to show", async () => {
    savePunts([]);
    const days = Array.from({ length: 12 }, (_, index) => ({
      date: `2026-11-${11 + index}`,
      open: 1,
    }));
    actions = buildActionsReport({ openLineupSlots: { days } });
    showWeekly();
    const [, , row] = within(await screen.findByTestId("available-players")).getAllByRole("row");
    expect(row).toHaveTextContent("2 nights count");
  });

  it("ranks nobody for this week without open slots, says so, and still sorts the season", async () => {
    const user = userEvent.setup();
    savePunts([]);
    actions = buildActionsReport({
      openLineupSlots: { days: null },
      availableThisWeek: withoutOrder("no-forecast"),
      categoryChances: { "12": { chance: null, settled: false, reason: "schedule-not-read" } },
    });
    showWeekly();

    const pickups = within(await card("Available players"));
    expect(await pickups.findByText("Open slots not checked.")).toBeInTheDocument();
    expect(pickups.queryByTestId("available-players")).toBeNull();
    await user.click(pickups.getByRole("button", { name: "Rest of season" }));
    expect(pickups.getByTestId("available-players")).toBeInTheDocument();
  });

  it("says when a ranking is empty, and warns when Yahoo's player list was cut short", async () => {
    const user = userEvent.setup();
    savePunts([]);
    actions = buildActionsReport({
      pool: { playersRead: 50, complete: false },

      availableThisSeason: buildSeasonRanking(0),
    });
    showWeekly();

    const pickups = within(await card("Available players"));
    expect(await pickups.findByText("Not every player was read.")).toBeInTheDocument();
    await user.click(pickups.getByRole("button", { name: "Rest of season" }));
    expect(pickups.getByText("No available player can be rated.")).toBeInTheDocument();
  });

  it("keeps the available players in a week without an opponent", async () => {
    savePunts([]);
    const { score, outlook, availableThisWeek } = buildActionsReport();
    const { players } = availableThisWeek;
    actions = buildActionsReport({
      categoryChances: null,
      availableThisWeek: {
        ...availableThisWeek,
        order: { kind: "equal-weights" },
        players: players.map((player) => ({ ...player, plan: null })),
      },
      score: { ...score, opponent: null },
      outlook: { ...outlook, diff: null },
    });
    showWeekly();

    expect(await screen.findByText(/Your team has no matchup this week/)).toBeVisible();
    const table = within(await screen.findByTestId("available-players"));
    expect(screen.getByText("No matchup this week.")).toBeVisible();
    expect(table.queryByText("Chance now")).toBeNull();
    expect(table.queryByRole("columnheader", { name: /WINS/ })).toBeNull();
    expect(table.queryByRole("button")).toBeNull();
  });

  it("opens what each add brings, by keyboard too", async () => {
    savePunts([]);
    showWeekly();
    const summary = await screen.findByTestId("adds-summary");
    expect(summary).toHaveTextContent(
      "Most category wins from one spot: 1 add +0.36 · 2 adds +0.44"
    );
    const rows = within(summary).getAllByRole("row", { hidden: true });
    expect(rows.map((row) => row.textContent)).toEqual([
      "Adds usedThis add bringsTotal",
      "1+0.36+0.36",
      "2+0.08+0.44",
    ]);
    expect(
      screen.getByText("Wins don't subtract what you lose by dropping someone.")
    ).toBeInTheDocument();
  });

  it("calls the list hypothetical when no adds are left", async () => {
    savePunts([]);
    const week = buildWeekRanking(3);
    actions = buildActionsReport({
      addsLeft: { mine: { thisWeek: limited(0), thisSeason: limited(5) }, theirs: null },
      availableThisWeek: {
        ...week,
        order: {
          kind: "streaming",
          addsAllowed: 0,
          hypothetical: true,
          winsByAdds: [{ adds: 1, winsAdded: 0.36, thisAddBrings: 0.36 }],
        },
      },
    });
    showWeekly();
    expect(await screen.findByTestId("adds-summary")).toHaveTextContent(
      "If you had one add: +0.36"
    );
    expect(screen.getByTestId("adds-left").textContent).toBe("0 adds left this week");
  });

  it("opens a player's nights and chances from the keyboard, and returns to the name", async () => {
    const user = userEvent.setup();
    savePunts(["5", "19"]);
    showWeekly();
    const list = within(await screen.findByTestId("available-players"));
    const name = list.getByRole("button", { name: /Quinn Rivers 2/ });
    name.focus();
    await user.keyboard("{Enter}");
    const sheet = within(await screen.findByRole("dialog", { name: "Quinn Rivers 2" }));
    expect(sheet.getByText("PG, SG · uses 2 of 2 adds")).toBeVisible();
    const nights = sheet.getAllByRole("listitem").map((night) => night.textContent);
    expect(nights).toEqual(["Thu Wait", "Sat Start"]);

    const rows = within(sheet.getByTestId("pickup-chances")).getAllByRole("row");
    expect(rows[0]).toHaveTextContent("Chance to winNowAfter SatWith later adds");
    // Punted categories aren't there.
    expect(rows.map((row) => within(row).queryAllByRole("rowheader")[0]?.textContent)).toEqual([
      undefined,
      "FT%",
      "3PM",
      "PTS",
      "REB",
      "AST",
      "STL",
      "BLK",
      "Category wins added",
    ]);
    expect(rows[1]).toHaveTextContent("FT%54%57%59%");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(name).toHaveFocus();
  });

  it("leaves out later adds for a player whose plan has none", async () => {
    savePunts([]);
    showWeekly();
    const list = within(await screen.findByTestId("available-players"));
    await userEvent.setup().click(list.getByRole("button", { name: /Quinn Rivers 3/ }));
    const sheet = within(await screen.findByRole("dialog", { name: "Quinn Rivers 3" }));
    expect(sheet.getByText("SF · uses 1 of 2 adds")).toBeVisible();
    expect(sheet.queryByText("With later adds")).toBeNull();
    expect(sheet.queryByText("Later add")).toBeNull();
  });

  it.each([
    ["eight categories, one a ratio", EIGHT_CATEGORIES],
    ["ten categories", TEN_CATEGORIES],
  ])("shows every category of a league with %s", async (_name, categories) => {
    savePunts([]);
    actions = buildActionsReport({ categories: [...categories] });
    showWeekly();

    const table = within(await screen.findByTestId("available-players"));
    expect(table.getAllByRole("columnheader")).toHaveLength(categories.length + 1);
  });
});

describe("Analytics, daily recap", () => {
  it("has a row for each player who stands out against their average, and a line for the rest", async () => {
    show();

    const you = await card("You");
    const table = within(await screen.findByTestId("last-night-mine"));
    const rows = table.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getByRole("rowheader").textContent)).toEqual([
      "C. Knollblowout",
      "B. Knollminup",
      "D. Knollhot 14 days",
      "E. Knollunexplained",
    ]);
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent);
    // Normal stats are dots; attempts are neither good nor bad, and more turnovers are bad.
    expect(cells(rows[0])).toEqual([
      "−12, very unusual, bad",
      "0−8 attempts, unusual",
      "·normal",
      "·normal",
      "−11, unusual, bad",
      "·normal",
      "·normal",
      "·normal",
      "·normal",
      "+3, unusual, bad",
    ]);
    expect(cells(rows[2])[1]).toBe("+18, unusual, good0 attempts");
    expect(screen.getByTestId("report-coverage")).toHaveTextContent(
      "Tue, Nov 10 All games final vs last 30 days"
    );
    expect(you).toHaveTextContent("Normal night: A. Knoll, I. Knoll");
    expect(await card("Team 8")).toHaveTextContent("C. Knoll");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("explains every mark behind the i, for the view shown", async () => {
    const user = userEvent.setup();
    const { unmount } = show();
    await user.click(screen.getByRole("button", { name: "How to read this" }));
    const daily = await screen.findByRole("dialog", { name: "How to read Daily recap" });
    expect(daily).toHaveTextContent("Games in progress aren't included.");
    expect(daily).toHaveTextContent("Decided by 20 or more, and sat early");
    unmount();
    showWeekly();
    await user.click(screen.getByRole("button", { name: "How to read this" }));
    const weekly = await screen.findByRole("dialog", { name: "How to read Weekly outlook" });
    expect(weekly).toHaveTextContent("live games included");
    expect(weekly).toHaveTextContent("Total diff plus games left");
  });

  it("points to unusual stats off screen, and scrolls to them", async () => {
    // happy-dom lays nothing out: 4 of 10 columns of 40 fit beside the names.
    const size = (name: string, get: (this: HTMLElement) => number) =>
      vi.spyOn(HTMLElement.prototype, name as "offsetLeft", "get").mockImplementation(get);
    const spies = [
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(500),
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(260),
      size("offsetWidth", () => 40),
      size("offsetLeft", function () {
        return this.hasAttribute("data-column")
          ? 100 + 40 * ([...(this.parentElement?.children ?? [])].indexOf(this) - 1)
          : 0;
      }),
    ];
    const scrollTo = vi.fn();
    vi.spyOn(Element.prototype, "scrollTo").mockImplementation(scrollTo);
    show();
    const rows = within(await screen.findByTestId("last-night-mine"))
      .getAllByRole("row")
      .slice(1);
    const arrows = rows.map((row) => within(row).queryByTestId("more-right") !== null);
    // Points and turnovers, assists, points; the last has nothing unusual.
    expect(arrows).toEqual([true, true, true, false]);
    await userEvent.setup().click(within(rows[0]).getByTestId("more-right"));
    expect(scrollTo).toHaveBeenCalledWith({ left: 500, behavior: "smooth" });
    spies.forEach((spy) => spy.mockRestore());
  });

  it("opens a player's game, form and checks in a sheet, and returns to the name", async () => {
    const user = userEvent.setup();
    show();
    const name = await within(await card("You")).findByRole("button", { name: /Casey Knoll/ });
    await user.click(name);

    const sheet = within(await screen.findByRole("dialog", { name: "Casey Knoll" }));
    expect(sheet.getByTestId("report-form")).toHaveTextContent("Avg before9 GP");
    expect(sheet.getByRole("row", { name: /^FG%/ })).toHaveTextContent("FG%.300 6/20.480.472");
    expect(sheet.getByRole("row", { name: /^MIN/ })).toHaveTextContent("MIN2131.430.8");
    expect(sheet.getByTestId("report-checks")).toHaveTextContent("BlowoutYes27-point game");
    expect(sheet.getByTestId("report-checks")).toHaveTextContent("TeammatesNot checked");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(name).toHaveFocus();
  });

  it("shows only the user's team in a week without an opponent", async () => {
    theirs = buildPlayersReport({ team: null, players: [], notPlayed: [] });
    show();
    expect(await card("You")).toBeVisible();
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
  });

  it("shows missing stats as unknown, and says when nobody played or stood out", async () => {
    const [normal, player] = buildPlayersReport().players;
    const unknown = { difference: null, shade: 0 as const };
    mine = buildPlayersReport({
      players: [
        {
          ...player,
          line: { game: null, minutes: { value: null }, stats: {} },
          night: player.night && { ...player.night, stats: { "2": unknown, "3": unknown } },
        },
      ],
      notPlayed: [],
    });
    theirs = buildPlayersReport({
      team: { teamKey: `${LEAGUE}.t.8`, teamName: "Team 8" },
      players: [],
      notPlayed: [],
    });
    const { unmount } = show();
    const [, row] = within(await screen.findByTestId("last-night-mine")).getAllByRole("row");
    const cells = within(row).getAllByRole("cell");
    expect(cells.map((cell) => cell.textContent)).toEqual(Array.from({ length: 10 }, () => "—"));
    expect(await card("Team 8")).toHaveTextContent("Nobody played.");

    await userEvent.setup().click(within(row).getByRole("button", { name: /Blake Knoll/ }));
    const sheet = within(await screen.findByRole("dialog", { name: "Blake Knoll" }));
    expect(sheet.getByRole("row", { name: /^MIN/ })).toHaveTextContent("MIN—31.430.8");
    unmount();

    mine = buildPlayersReport({ players: [{ ...normal, night: null }] });
    show();
    expect(await card("You")).toHaveTextContent("Nobody stood out.");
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
    expect(await card("You")).toBeVisible();
    broken = false;
    await user.click(retry);
    expect(await card("Team 8")).toBeVisible();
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
    expect(screen.queryByRole("region", { name: "You" })).toBeNull();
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
