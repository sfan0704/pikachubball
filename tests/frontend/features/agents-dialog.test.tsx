/**
 * @vitest-environment happy-dom
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentsDialog } from "../../../client/src/features/account/AgentsDialog";
import { jsonResponse } from "../../support/fetch";

const CLAUDE = {
  clientId: "9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d",
  name: "Claude",
  allowedAt: "2026-12-27T10:30:16Z",
};

/** A server holding `agents`; DELETE removes one. */
function serveAgents(agents: (typeof CLAUDE)[], failList = false) {
  let current = [...agents];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") {
      current = current.filter((agent) => !url.endsWith(agent.clientId));
      return jsonResponse({ disconnected: true });
    }
    return failList
      ? jsonResponse({ code: "INTERNAL_ERROR", message: "x", requestId: "r-1" }, 500)
      : jsonResponse({ agents: current });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function show(returnFocus = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AgentsDialog open onOpenChange={() => undefined} returnFocus={returnFocus} />
    </QueryClientProvider>
  );
  return screen.getByRole("dialog", { name: "Agents" });
}

afterEach(() => vi.unstubAllGlobals());

describe("AgentsDialog", () => {
  it("shows the server URL and the steps to connect an agent", async () => {
    serveAgents([]);
    const dialog = show();

    expect(within(dialog).getByTestId("agents-server-url")).toHaveTextContent(
      `${window.location.origin}/mcp`
    );
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((step) => step.textContent)
    ).toEqual([
      "In your agent, add a custom connector with this URL.",
      "When it opens Pikachu, sign in with Yahoo if asked.",
      "Choose Allow.",
    ]);
    expect(await within(dialog).findByText("No agents connected yet.")).toBeVisible();
  });

  it("copies the server URL, and says so when it can't", async () => {
    serveAgents([]);
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("no"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show();

    await userEvent.click(screen.getByRole("button", { name: "Copy server URL" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/mcp`);
    expect(screen.getByRole("status")).toHaveTextContent("Copied.");

    await userEvent.click(screen.getByRole("button", { name: "Copy server URL" }));
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't copy.");
  });

  it("lists connected agents with when they were allowed, and disconnects one", async () => {
    const fetch = serveAgents([CLAUDE]);
    show();

    const row = await screen.findByTestId("agent-row");
    expect(row).toHaveTextContent("Claude");
    expect(row).toHaveTextContent("Allowed Dec 27, 2026");
    await userEvent.click(within(row).getByRole("button", { name: "Disconnect Claude" }));

    expect(await screen.findByText("No agents connected yet.")).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(
      `/api/me/agents/${CLAUDE.clientId}`,
      expect.objectContaining({ method: "DELETE" })
    );
  });

  it("says when the list can't load, and tries again", async () => {
    const fetch = serveAgents([], true);
    show();

    expect(await screen.findByRole("alert")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it("says when a disconnect fails", async () => {
    serveAgents([CLAUDE]);
    show();
    const row = await screen.findByTestId("agent-row");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: "INTERNAL_ERROR", message: "x", requestId: "r" }, 500))
    );

    await userEvent.click(within(row).getByRole("button", { name: "Disconnect Claude" }));

    expect(await within(row).findByRole("alert")).toBeVisible();
  });
});
