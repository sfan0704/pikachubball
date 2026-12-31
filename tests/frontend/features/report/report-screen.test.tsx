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
import { DEFAULT_BOARD } from "../../../../client/src/features/league/league-board-state";
import type { ReportView } from "../../../../client/src/features/league/screens";
import { ReportScreen } from "../../../../client/src/features/report/ReportScreen";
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

const onSelect = vi.fn();

function show(report: ReportView = "week", leagueKey = LEAGUE) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FreshnessProvider>
        <Router hook={memoryLocation({ path: "/" }).hook}>
          <ReportScreen
            selection={{
              leagueKey,
              teamKey: `${leagueKey}.t.11`,
              screen: "report",
              scope: "current",
              day: "today",
              opponent: null,
              board: DEFAULT_BOARD,
              report,
            }}
            onSelect={onSelect}
            onPickLeague={vi.fn()}
          />
        </Router>
      </FreshnessProvider>
    </QueryClientProvider>
  );
}

const savePunts = (punts: readonly string[], leagueKey = LEAGUE) => saved.set(leagueKey, punts);
const card = (name: string) => screen.findByRole("region", { name });

beforeEach(() => {
  resizeTo(390);
  saved.clear();
  puntsFailures = 0;
  requests.length = 0;
  onSelect.mockClear();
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

describe("Report, this week", () => {
  it("shows the score with games and adds left, and the pace with punts marked", async () => {
    savePunts(["5", "19"]);
    show();

    const score = await card("Score");
    expect(score).toHaveTextContent(/Team 11.*5.*3.*1.*Team 8/);
    expect(score).toHaveTextContent("19Games left16");
    expect(score).toHaveTextContent("2Adds left this week4");
    const pace = within(await card("Category pace"));
    const punted = pace.getByRole("columnheader", { name: /^FG%/ });
    expect(punted).toHaveTextContent("punt");
    expect(punted).toHaveAttribute("data-result", "loss");
    expect(pace.getByRole("columnheader", { name: /^FT%/ })).not.toHaveTextContent("punt");
    expect(pace.getByText("8 categories are still in play. REB looks settled.")).toBeVisible();
  });

  it("shows a dash, never 0, for adds and games Yahoo doesn't give", async () => {
    const { score } = buildActionsReport();
    actions = buildActionsReport({
      score: { ...score, team: { ...score.team, games: null } },
      addsLeft: { mine: { thisWeek: { value: null } }, theirs: null },
    });
    show();
    expect(await card("Score")).toHaveTextContent("—Games left16—Adds left this week—");
  });

  it("ranks nobody and checks no drops until punts are chosen", async () => {
    const user = userEvent.setup();
    show();

    const pickups = within(await card("Pickups"));
    expect(pickups.queryByTestId("pickups")).toBeNull();
    expect(await card("Your players to weigh")).toHaveTextContent("Drops not checked yet");
    expect(screen.queryByText("Finley Knoll")).toBeNull();

    await user.click(pickups.getByRole("button", { name: "Choose your punts" }));
    const picker = within(await screen.findByRole("dialog", { name: "Your punts" }));
    expect(picker.getByText("Saved to your account for this team.")).toBeInTheDocument();
    expect(picker.getByRole("button", { name: "Pick a category" })).toBeDisabled();
    await user.click(picker.getByRole("button", { name: "TO" }));
    await user.click(picker.getByRole("button", { name: "FG%" }));
    await user.click(picker.getByRole("button", { name: "PTS" }));
    await user.click(picker.getByRole("button", { name: "PTS" }));
    await user.click(picker.getByRole("button", { name: "Punt FG%, TO" }));

    expect(await pickups.findByTestId("pickups")).toBeInTheDocument();
    expect(requests).toContain("actions?punts=5%2C19");
    expect(pickups.getByTestId("punts-button")).toHaveTextContent("Punting FG%, TO");
    expect(await screen.findByText("Finley Knoll")).toBeInTheDocument();
    expect(saved.get(LEAGUE)).toEqual(["5", "19"]);
  });

  it("shows no old ranking or drop signal while new punts load", async () => {
    const user = userEvent.setup();
    savePunts([]);
    show();
    const pickups = within(await card("Pickups"));
    await pickups.findByTestId("pickups");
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

    expect(pickups.queryByTestId("pickups")).toBeNull();
    expect(screen.getByText("Checking drops.", { exact: false })).toBeInTheDocument();
    expect(await card("Score")).toBeVisible();
    finish();
    expect(await pickups.findByTestId("pickups")).toBeInTheDocument();
  });

  it("opens with the saved punts, reading the rankings once", async () => {
    savePunts(["5", "19"]);
    show();
    await screen.findByTestId("pickups");
    expect(requests.filter((path) => path.startsWith("actions"))).toEqual(["actions?punts=5%2C19"]);
  });

  it("says when punts couldn't be saved, ranks by them for this visit, and saves on a retry", async () => {
    const user = userEvent.setup();
    savePunts(["19"]);
    show();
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
    show();
    const retry = await screen.findByRole("button", { name: /Try again/ });
    expect(requests.filter((path) => path.startsWith("actions"))).toEqual([]);
    await user.click(retry);
    expect(await screen.findByTestId("punts-button")).toHaveTextContent("Punting TO");
  });

  it("remembers punts for each league on its own", async () => {
    const user = userEvent.setup();
    savePunts(["19"]);
    const { unmount } = show();
    expect(await screen.findByTestId("punts-button")).toHaveTextContent("Punting TO");
    unmount();

    const other = show("week", "466.l.200000");
    const pickups = within(await card("Pickups"));
    await user.click(pickups.getByRole("button", { name: "Choose your punts" }));
    await user.click(await screen.findByRole("button", { name: "No punts" }));
    expect(await pickups.findByTestId("punts-button")).toHaveTextContent("No punts");
    expect(await pickups.findByTestId("pickups")).toBeInTheDocument();
    other.unmount();

    show();
    expect(await screen.findByTestId("punts-button")).toHaveTextContent("Punting TO");
  });

  it("lists 5 streamers, then all of them, with the days that fit and waivers", async () => {
    const user = userEvent.setup();
    savePunts(["19"]);
    show();

    const pickups = within(await card("Pickups"));
    const rows = within(await pickups.findByTestId("pickups")).getAllByRole("listitem");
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
    expect(within(pickups.getByTestId("pickups")).getAllByRole("listitem")).toHaveLength(20);
    expect(pickups.queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("lists holds without open slots, 8 of them on a desktop", async () => {
    resizeTo(1280);
    const user = userEvent.setup();
    savePunts([]);
    show();

    const pickups = within(await card("Pickups"));
    await user.click(await pickups.findByRole("button", { name: "Hold" }));
    const rows = within(pickups.getByTestId("pickups")).getAllByRole("listitem");
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent("Rowan Rivers 1");
    expect(rows[0]).not.toHaveTextContent("fit");
    expect(pickups.queryByTestId("open-slots")).toBeNull();
  });

  it("ranks nobody for this week without open slots, says so, and still ranks holds", async () => {
    const user = userEvent.setup();
    savePunts([]);
    actions = buildActionsReport({
      openLineupSlots: { days: null },
      streamingPickups: {
        ...buildRanking(0, buildActionsReport().categories, true),
        playersUnranked: { "open-slot-games-unknown": 248 },
      },
    });
    show();

    const pickups = within(await card("Pickups"));
    expect(await pickups.findByText("Open slots not checked.")).toBeInTheDocument();
    expect(pickups.queryByTestId("pickups")).toBeNull();
    expect(pickups.queryByTestId("report-pool")).toBeNull();
    await user.click(pickups.getByRole("button", { name: "Hold" }));
    expect(pickups.getByTestId("pickups")).toBeInTheDocument();
  });

  it("says when a ranking is empty, and warns when Yahoo's player list was cut short", async () => {
    const user = userEvent.setup();
    savePunts([]);
    const { categories } = buildActionsReport();
    actions = buildActionsReport({
      pool: { playersRead: 50, complete: false },
      streamingPickups: buildRanking(0, categories, true),
      longTermHolds: buildRanking(0, categories, false),
    });
    show();

    const pickups = within(await card("Pickups"));
    expect(await pickups.findByText("Not every player was read.")).toBeInTheDocument();
    expect(
      pickups.getByText("No available player has a game that fits your open slots.")
    ).toBeInTheDocument();
    await user.click(pickups.getByRole("button", { name: "Hold" }));
    expect(pickups.getByText("No available player can be ranked.")).toBeInTheDocument();
  });

  it("keeps players and pickups in a week without an opponent", async () => {
    savePunts([]);
    const { score } = buildActionsReport();
    actions = buildActionsReport({
      score: { ...score, opponent: null, matchup: null },
      categoriesInPlay: null,
    });
    show();

    expect(await screen.findByRole("heading", { name: "No opponent this week" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Score" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Category pace" })).toBeNull();
    expect(await card("Your players to weigh")).toBeVisible();
    expect(await card("Pickups")).toBeVisible();
  });

  it("opens a weighed player in the sheet on a phone, and on My players from lg", async () => {
    const user = userEvent.setup();
    const phone = show();
    await user.click(await screen.findByRole("button", { name: "Blake Knoll" }));
    expect(await screen.findByRole("dialog", { name: "Blake Knoll" })).toBeVisible();
    expect(onSelect).not.toHaveBeenCalled();
    phone.unmount();

    resizeTo(1280);
    show();
    await user.click(await screen.findByRole("button", { name: "Blake Knoll" }));
    expect(onSelect).toHaveBeenCalledWith({ report: "players" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["eight categories, one a ratio", EIGHT_CATEGORIES],
    ["ten categories", TEN_CATEGORIES],
  ])("shows every category of a league with %s", async (_name, categories) => {
    savePunts([]);
    actions = buildActionsReport({ categories: [...categories] });
    show();

    const pace = within(await card("Category pace"));
    expect(pace.getAllByRole("columnheader")).toHaveLength(categories.length);
    const [row] = within(await screen.findByTestId("pickups")).getAllByRole("listitem");
    expect(within(row).getAllByRole("term")).toHaveLength(categories.length);
  });
});

describe("Report, players", () => {
  it("lists who played with findings first, then who didn't and why", async () => {
    show("players");

    const rows = within(await screen.findByTestId("report-players")).getAllByRole("listitem");
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent("Blake Knoll");
    expect(rows[0]).toHaveTextContent("29 min normally 18");
    expect(rows[0]).toHaveTextContent("Minutes up.");
    expect(within(rows[0]).getByTestId("injury-tag")).toHaveTextContent("DTD");
    expect(screen.getByRole("heading", { name: "Tue, Nov 10 · 6 played" })).toBeVisible();
    expect(screen.getByTestId("report-not-played")).toHaveTextContent("Gray KnollBOSO · Knee");
    expect(screen.queryByRole("note")).toBeNull();
    // Only the section shown is read.
    expect(requests).toEqual(["my_players"]);
  });

  it("opens a player's game, form and checks in a sheet, and returns to the name", async () => {
    const user = userEvent.setup();
    show("players");
    const name = await screen.findByRole("button", { name: "Casey Knoll" });
    await user.click(name);

    const sheet = within(await screen.findByRole("dialog", { name: "Casey Knoll" }));
    expect(sheet.getByTestId("report-form")).toHaveTextContent("Last 14 days6 GP");
    expect(sheet.getByRole("row", { name: /^FG%/ })).toHaveTextContent("FG%.300 6/20.490.472");
    expect(sheet.getByRole("row", { name: /^MIN/ })).toHaveTextContent("MIN2132.130.8");
    expect(sheet.getByTestId("report-checks")).toHaveTextContent("BlowoutYes27-point game");
    expect(sheet.getByTestId("report-checks")).toHaveTextContent("TeammatesNot checked");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(name).toHaveFocus();
  });

  it("keeps the details beside the list from lg, the first player's until one is picked", async () => {
    resizeTo(1280);
    const user = userEvent.setup();
    show("players");

    const panel = await screen.findByTestId("report-panel");
    expect(within(panel).getByRole("heading", { name: "Blake Knoll" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Devon Knoll" }));
    expect(within(panel).getByRole("heading", { name: "Devon Knoll" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Devon Knoll" })).toHaveAttribute(
      "aria-current",
      "true"
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says when the day isn't yesterday, or counted in last week's matchup", async () => {
    mine = buildPlayersReport({ yesterday: "no-games", inCurrentWeek: false });
    show("players");
    const lines = await screen.findAllByRole("note");
    expect(lines.map((line) => line.textContent)).toEqual([
      "No NBA games yesterday. This is the last day with finished games.",
      "Last week's matchup. These games counted there, not in this week's.",
    ]);
  });

  it("shows a missing stat and an unknown normal as unknown", async () => {
    const [player] = buildPlayersReport().players;
    mine = buildPlayersReport({
      players: [
        {
          ...player,
          line: { game: null, minutes: { value: null }, stats: {} },
          findings: {
            ...player.findings,
            blowout: { result: "not-checked", numbers: { margin: null, normalMinutes: null } },
          },
        },
      ],
      notPlayed: [],
    });
    show("players");
    const [row] = within(await screen.findByTestId("report-players")).getAllByRole("listitem");
    expect(row).toHaveTextContent("— min");
    expect(row).not.toHaveTextContent("normally");
    expect(within(row).getAllByRole("definition")[0]).toHaveTextContent("—");
    expect(screen.queryByTestId("report-not-played")).toBeNull();
  });

  it("reports the opponent, or that there is none", async () => {
    const { unmount } = show("opponent");
    expect(await screen.findByTestId("report-players")).toBeInTheDocument();
    expect(requests).toEqual(["opponent_players"]);
    unmount();

    theirs = buildPlayersReport({ team: null, players: [], notPlayed: [] });
    show("opponent");
    expect(await screen.findByRole("heading", { name: "No opponent this week" })).toBeVisible();
    expect(screen.getByRole("navigation", { name: "Report section" })).toBeVisible();
  });
});

describe("Report without data", () => {
  it.each([
    ["season-not-started", "The season hasn't started"],
    ["season-finished", "The season is over"],
    ["no-finished-games", "No finished games"],
  ] as const)("replaces the report with a message: %s", async (status, title) => {
    actions = { status, fetchedAt: REPORT_FETCHED_AT };
    mine = { status, fetchedAt: REPORT_FETCHED_AT };
    show();
    expect(await screen.findByRole("heading", { name: title })).toBeVisible();
    expect(screen.queryByRole("navigation", { name: "Report section" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Pickups" })).toBeNull();
  });

  it("shows the app's error with Try again when Yahoo fails, and recovers", async () => {
    const user = userEvent.setup();
    failures = 1;
    show("players");
    await user.click(await screen.findByRole("button", { name: /Try again/ }));
    expect(await screen.findByTestId("report-players")).toBeInTheDocument();
  });

  it("links each section by its URL", async () => {
    show("opponent");
    const bar = within(await screen.findByRole("navigation", { name: "Report section" }));
    const team = `/leagues/${LEAGUE}/teams/${LEAGUE}.t.11/report`;
    expect(bar.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      team,
      `${team}/players`,
      `${team}/opponent`,
    ]);
    expect(bar.getByRole("link", { name: "Opponent" })).toHaveAttribute("aria-current", "page");
  });
});
