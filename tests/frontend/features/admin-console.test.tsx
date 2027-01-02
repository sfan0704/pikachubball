/**
 * @vitest-environment happy-dom
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminPerson } from "../../../shared/api/admin";
import { AuthProvider } from "../../../client/src/lib/auth";
import AdminPage from "../../../client/src/pages/AdminPage";
import { declareBreakpoints } from "../../support/breakpoints";
import { jsonResponse } from "../../support/fetch";
import { resizeTo, START_WIDTH } from "../../support/viewport";

const SELF = "11111111-1111-4111-8111-111111111111";
const LEE = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const RILEY = "aaaaaaaa-aaaa-4aaa-8aaa-000000000002";
const MORGAN = "aaaaaaaa-aaaa-4aaa-8aaa-000000000003";
const JAMIE = "aaaaaaaa-aaaa-4aaa-8aaa-000000000004";
const LEAGUE = "466.l.100000";

const grant = (endsAt: string | null, startsAt = "2026-11-01T00:00:00Z") => ({
  feature: "agent_connector" as const,
  startsAt,
  endsAt,
  grantedAt: startsAt,
  note: null,
});

const person = (userId: string, name: string, extra: Partial<AdminPerson> = {}): AdminPerson => ({
  userId,
  profileName: name,
  email: `${name.split(" ")[0].toLowerCase()}@example.test`,
  fantasyName: null,
  signedUpAt: "2026-12-28T15:00:00Z",
  access: [],
  connectedAgents: 0,
  ...extra,
});

const PEOPLE: AdminPerson[] = [
  person(SELF, "Howard F.", { access: [grant(null)], connectedAgents: 2 }),
  person(JAMIE, "Jamie Park", { access: [grant("2027-05-01T03:59:59Z")], connectedAgents: 1 }),
  person(RILEY, "Riley Ortiz", { connectedAgents: 1 }),
  person(MORGAN, "Morgan Lee", { email: null }),
  person(LEE, "Lee Chen", { access: [grant("2026-12-02T04:59:59Z")] }),
];

const ME = {
  user: { id: SELF, displayName: "Howard", email: null },
  yahoo: { connected: true },
  features: { matchupAndLeague: true, players: true, projections: false },
  access: ["agent_connector"],
  isAdmin: true,
  preferences: { selectedLeagueKey: LEAGUE, selectedTeamKey: null, display: {} },
};

const LEAGUES = {
  leagues: [
    {
      leagueKey: LEAGUE,
      teamKey: `${LEAGUE}.t.11`,
      name: "Test League",
      season: 2026,
      status: "active",
      syncedAt: "2026-12-29T00:00:00Z",
    },
  ],
};

type Call = { url: string; method: string; body: unknown };

const REFUSED = { code: "INTERNAL_ERROR", message: "no", requestId: "r" };

function serve({
  isAdmin = true,
  inLeague = [RILEY],
  activity = "some",
  changes = "work",
  meFails = false,
  meStatus = 503,
  meOutcomes,
}: {
  isAdmin?: boolean;
  inLeague?: string[];
  activity?: "some" | "none" | "fails";
  changes?: "work" | "fail";
  meFails?: boolean;
  meStatus?: number;
  /** Status for each successive `/api/me` call (200 = signed in); the last repeats. */
  meOutcomes?: number[];
} = {}) {
  const calls: Call[] = [];
  let meCalls = 0;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === "/api/me") {
      const status = meOutcomes
        ? meOutcomes[Math.min(meCalls++, meOutcomes.length - 1)]
        : meFails
          ? meStatus
          : 200;
      return status === 200
        ? jsonResponse({ ...ME, isAdmin })
        : jsonResponse(
            {
              code: status === 401 ? "UNAUTHORIZED" : "AUTH_UNAVAILABLE",
              message: "x",
              requestId: "r",
            },
            status
          );
    }
    if (url === "/api/leagues") return jsonResponse(LEAGUES);
    if (url === "/api/admin/people") return jsonResponse({ leagueKey: null, people: PEOPLE });
    if (url.startsWith("/api/admin/people?league=")) {
      const people = PEOPLE.filter((one) => inLeague.includes(one.userId)).map((one) => ({
        ...one,
        fantasyName: "Riley",
      }));
      return jsonResponse({ leagueKey: LEAGUE, people });
    }
    if (url === "/api/admin/activity" && activity === "fails") return jsonResponse(REFUSED, 500);
    if (url === "/api/admin/activity" && activity === "none") return jsonResponse({ activity: [] });
    if (method !== "GET" && changes === "fail") return jsonResponse(REFUSED, 500);
    if (url === "/api/admin/activity") {
      return jsonResponse({
        activity: [
          {
            at: "2026-12-29T18:00:00Z",
            action: "grant",
            userId: RILEY,
            feature: "agent_connector",
            endsAt: null,
          },
          {
            at: "2026-12-29T18:00:00Z",
            action: "grant",
            userId: MORGAN,
            feature: "agent_connector",
            endsAt: null,
          },
          {
            at: "2026-12-28T18:00:00Z",
            action: "revoke",
            userId: null,
            feature: "agent_connector",
            endsAt: null,
          },
        ],
      });
    }
    if (url === "/api/admin/access") return jsonResponse({ granted: 2 });
    if (url.startsWith("/api/admin/access/")) return jsonResponse({ changed: true });
    return jsonResponse({ code: "NOT_FOUND", message: "no", requestId: "r" }, 404);
  });
  vi.stubGlobal("fetch", fetch);
  return calls;
}

function show(
  path = "/admin",
  tab: "people" | "activity" = "people",
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) {
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook} searchHook={location.searchHook}>
        <AuthProvider>
          <AdminPage tab={tab} />
        </AuthProvider>
      </Router>
    </QueryClientProvider>
  );
  return location;
}

const row = (name: string) =>
  screen
    .getAllByTestId("person-row")
    .find((element) => element.textContent?.includes(name)) as HTMLElement;

beforeAll(declareBreakpoints);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-29T19:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resizeTo(START_WIDTH);
});

describe("the admin console from md", () => {
  it("is the not-found page to anyone but the admin", async () => {
    const calls = serve({ isAdmin: false });
    show();

    expect(
      await screen.findByRole("heading", { name: "This page doesn't exist" })
    ).toBeInTheDocument();
    expect(calls.some((call) => call.url.startsWith("/api/admin"))).toBe(false);
  });

  it("lists everyone with their access, and lets only people without access be ticked", async () => {
    serve();
    show();
    await screen.findByTestId("people-table");

    expect(within(row("Jamie Park")).getByTestId("access-badge")).toHaveTextContent("Active");
    expect(within(row("Riley Ortiz")).queryByTestId("access-badge")).not.toBeInTheDocument();
    expect(within(row("Lee Chen")).getByTestId("access-badge")).toHaveTextContent("Ended");
    expect(row("Morgan Lee")).toHaveTextContent("no email");
    expect(screen.getByRole("checkbox", { name: "Select Jamie Park" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Select Lee Chen" })).toBeEnabled();
    // The admin's own grant changes only through the runbook.
    expect(within(row("Howard F.")).queryByRole("button")).not.toBeInTheDocument();
    expect(
      within(row("Jamie Park")).getByRole("button", { name: "Revoke Jamie Park" })
    ).toBeVisible();
  });

  it("filters to people with access, and back to everyone", async () => {
    serve();
    show();
    await screen.findByTestId("people-table");

    await userEvent.click(screen.getByRole("button", { name: "Has access" }));
    expect(screen.getAllByTestId("person-row").map((element) => element.textContent)).toEqual([
      expect.stringContaining("Howard F."),
      expect.stringContaining("Jamie Park"),
    ]);
    expect(screen.queryByRole("button", { name: /no access/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getAllByTestId("person-row")).toHaveLength(5);
  });

  it("picks a league into the address and shows its people with their nickname", async () => {
    serve();
    const location = show();
    await screen.findByTestId("people-table");

    await userEvent.selectOptions(screen.getByTestId("admin-league-picker"), LEAGUE);

    expect(location.history.at(-1)).toBe(`/admin?league=${LEAGUE}`);
    await waitFor(() => expect(screen.getAllByTestId("person-row")).toHaveLength(1));
    expect(row("Riley Ortiz")).toHaveTextContent("Riley");
  });

  it("selects all who can be ticked, and grants them until the end of the season by default", async () => {
    const calls = serve();
    show();
    await screen.findByTestId("people-table");

    await userEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Grant agent tools" }));

    const dialog = await screen.findByRole("dialog", { name: "Grant agent tools to 3 people" });
    expect(
      within(dialog).getByRole("radio", { name: /End of season · Apr 30, 2027/ })
    ).toBeChecked();
    await userEvent.type(within(dialog).getByLabelText("Note (optional)"), "League beta");
    await userEvent.click(within(dialog).getByRole("button", { name: "Grant" }));

    await waitFor(() =>
      expect(calls.find((call) => call.method === "POST")?.body).toEqual({
        feature: "agent_connector",
        userIds: [RILEY, MORGAN, LEE],
        endsAt: "2027-05-01T03:59:59.000Z",
        note: "League beta",
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("0 selected")).toBeInTheDocument();
  });

  it("grants with no end, or until a picked date after today", async () => {
    const calls = serve();
    show();
    await screen.findByTestId("people-table");
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Riley Ortiz" }));
    await userEvent.click(screen.getByRole("button", { name: "Grant agent tools" }));
    const dialog = await screen.findByRole("dialog", { name: "Grant agent tools to 1 person" });

    await userEvent.click(within(dialog).getByRole("radio", { name: "Pick a date" }));
    expect(within(dialog).getByRole("button", { name: "Grant" })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole("radio", { name: "No end" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Grant" }));

    await waitFor(() =>
      expect(calls.find((call) => call.method === "POST")?.body).toMatchObject({
        userIds: [RILEY],
        endsAt: null,
        note: null,
      })
    );
  });

  it("asks before revoking, and cancelling changes nothing", async () => {
    const calls = serve();
    show();
    await screen.findByTestId("people-table");

    await userEvent.click(screen.getByRole("button", { name: "Revoke Jamie Park" }));
    const confirm = await screen.findByRole("alertdialog", {
      name: "Revoke agent tools for Jamie Park?",
    });
    await userEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Revoke Jamie Park" }));
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke" })
    );
    await waitFor(() =>
      expect(calls.find((call) => call.method === "DELETE")?.url).toBe(
        `/api/admin/access/${JAMIE}?feature=agent_connector`
      )
    );
  });

  it("changes when a grant ends", async () => {
    const calls = serve();
    show();
    await screen.findByTestId("people-table");

    await userEvent.click(screen.getByRole("button", { name: "Change end for Jamie Park" }));
    const dialog = await screen.findByRole("dialog", { name: "Jamie Park" });
    expect(within(dialog).getByRole("radio", { name: /End of season/ })).toBeChecked();
    await userEvent.click(within(dialog).getByRole("radio", { name: "No end" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(calls.find((call) => call.method === "PATCH")).toEqual({
        url: `/api/admin/access/${JAMIE}`,
        method: "PATCH",
        body: { feature: "agent_connector", endsAt: null },
      })
    );
  });
});

describe("the admin console on a phone", () => {
  beforeEach(() => resizeTo(390));

  it("lists people as rows; tapping one with a grant opens its sheet with Revoke access", async () => {
    serve();
    show();
    await screen.findByTestId("people-list");

    expect(row("Jamie Park")).toHaveTextContent("Ends Apr 30, 2027 · 1 agent · joined Dec 28");
    await userEvent.click(within(row("Jamie Park")).getByRole("button", { name: /^Jamie Park/ }));
    const sheet = await screen.findByRole("dialog", { name: "Jamie Park" });
    await userEvent.click(within(sheet).getByRole("button", { name: "Revoke access" }));

    expect(await screen.findByRole("alertdialog")).toBeVisible();
  });

  it("selects all from the list and grants from the bottom bar", async () => {
    serve();
    show();
    await screen.findByTestId("people-list");

    await userEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("button", { name: "Clear selection" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Grant agent tools" }));

    expect(
      await screen.findByRole("dialog", { name: "Grant agent tools to 3 people" })
    ).toBeVisible();
  });
});

describe("Activity", () => {
  it("lists the latest actions, a grant to several people on one line", async () => {
    serve();
    show("/admin/activity", "activity");

    const list = await screen.findByTestId("activity-list");
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent)
    ).toEqual([
      "Granted · Riley Ortiz, Morgan LeeDec 29 · ends never",
      "Revoked · Deleted accountDec 28",
    ]);
    expect(screen.getByRole("link", { name: "Activity" })).toHaveAttribute("aria-current", "page");
  });

  it("says when nothing has changed yet", async () => {
    serve({ activity: "none" });
    show("/admin/activity", "activity");

    expect(await screen.findByText("No changes yet.")).toBeInTheDocument();
  });

  it("says when Activity can't load, and tries again", async () => {
    const calls = serve({ activity: "fails" });
    show("/admin/activity", "activity");

    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));

    await waitFor(() =>
      expect(calls.filter((call) => call.url === "/api/admin/activity")).toHaveLength(2)
    );
    expect(screen.getByRole("alert")).toBeVisible();
  });
});

describe("a change the server refuses", () => {
  it("keeps the person's sheet open and says why", async () => {
    serve({ changes: "fail" });
    show();
    await screen.findByTestId("people-table");

    await userEvent.click(screen.getByRole("button", { name: "Change end for Lee Chen" }));
    const dialog = await screen.findByRole("dialog", { name: "Lee Chen" });
    expect(within(dialog).getByRole("radio", { name: "Pick a date" })).toBeChecked();
    await userEvent.click(within(dialog).getByRole("radio", { name: "No end" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByRole("alert")).toBeVisible();
  });

  it("keeps the revoke question open and says why, until Cancel", async () => {
    serve({ changes: "fail" });
    show();
    await screen.findByTestId("people-table");

    await userEvent.click(screen.getByRole("button", { name: "Revoke Jamie Park" }));
    const confirm = await screen.findByRole("alertdialog");
    await userEvent.click(within(confirm).getByRole("button", { name: "Revoke" }));
    expect(await within(confirm).findByRole("alert")).toBeVisible();

    await userEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });
});

describe("AdminPage when the sign-in check fails", () => {
  it("shows a retryable error, not not-found, and Try again rechecks", async () => {
    const calls = serve({ meOutcomes: [503, 503] });
    show();

    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in isn't working right now");
    const meCalls = () => calls.filter((call) => call.url === "/api/me").length;
    const before = meCalls();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(meCalls()).toBe(before + 1));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in isn't working right now");
  });
});

describe("AdminPage when the session has ended", () => {
  it("goes to the sign-in page instead of acting on stale admin status", async () => {
    serve({ meOutcomes: [200, 401] });
    // staleTime keeps later observers from refetching /api/me on mount; the
    // invalidation below is the one refetch that meets the 401.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const location = show("/admin", "people", client);

    // The admin console is up on the seeded admin read; then the session ends.
    await screen.findByTestId("people-table");
    await act(() => client.invalidateQueries({ queryKey: ["me"] }));

    await waitFor(() => expect(location.history?.at(-1)).toBe("/auth"));
    expect(screen.queryByTestId("people-table")).not.toBeInTheDocument();
  });
});
