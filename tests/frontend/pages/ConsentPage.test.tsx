/**
 * @vitest-environment happy-dom
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ConsentPage from "../../../client/src/pages/ConsentPage";
import { ApiError } from "../../../client/src/api/errors";
import { jsonResponse } from "../../support/fetch";

const ID = "4xtrupa6wugcofkvd2bhefcdy5p2fju3";
const auth = vi.hoisted(() => ({
  state: {
    user: { id: "u1", displayName: "Howard", access: ["agent_connector"] } as {
      id: string;
      displayName: string | null;
      access: string[];
    } | null,
    isLoading: false,
    error: null as Error | null,
    retry: vi.fn(),
  },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => auth.state }));

let assign: ReturnType<typeof vi.spyOn>;

function open(search = `?authorization_id=${ID}`) {
  window.history.replaceState(null, "", `/oauth/consent${search}`);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ConsentPage />
    </QueryClientProvider>
  );
}

function serve(details: unknown, status = 200) {
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const { decision } = JSON.parse(String(init.body)) as { decision: string };
      return jsonResponse({ redirectUrl: `https://claude.ai/cb?${decision}=1` });
    }
    return jsonResponse(details, status);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const PENDING = { status: "pending", agentName: "Claude", redirectHost: "claude.ai" };

beforeEach(() => {
  auth.state = {
    user: { id: "u1", displayName: "Howard", access: ["agent_connector"] },
    isLoading: false,
    error: null,
    retry: vi.fn(),
  };
  assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ConsentPage", () => {
  it("asks whether to let the agent read, and says what it can't do", async () => {
    serve(PENDING);
    open();

    expect(
      await screen.findByRole("heading", { name: "Allow “Claude” to read your leagues?" })
    ).toBeVisible();
    expect(screen.getByText(/nothing else/)).toHaveTextContent("can't change anything");
    expect(screen.getByText("claude.ai")).toBeVisible();
  });

  it("presents the name as the agent's own choice, beside where the answer returns to", async () => {
    serve({ ...PENDING, agentName: "Pikachu Basketball" });
    open();

    await screen.findByRole("heading", {
      name: "Allow “Pikachu Basketball” to read your leagues?",
    });
    expect(screen.getByText(/Agents choose their own names/)).toHaveTextContent(
      "takes you back to claude.ai: allow it only if you just started connecting an agent there."
    );
    // The name appears once, in quotes, not as the subject of the page's own sentences.
    expect(screen.getAllByText(/Pikachu Basketball”/)).toHaveLength(1);
  });

  it("says whose page it is and which Yahoo account is signed in", async () => {
    serve(PENDING);
    open();

    expect(await screen.findByText(/Signed in with Yahoo as/)).toHaveTextContent(
      "Signed in with Yahoo as Howard."
    );
    expect(screen.getByText("Pikachu Basketball")).toBeVisible();
  });

  it("leaves the account line out when Yahoo gave no name", async () => {
    auth.state = {
      user: { id: "u1", displayName: null, access: ["agent_connector"] },
      isLoading: false,
      error: null,
      retry: vi.fn(),
    };
    serve(PENDING);
    open();

    await screen.findByRole("button", { name: "Allow" });
    expect(screen.queryByText(/Signed in with Yahoo as/)).toBeNull();
  });

  it.each([
    ["Allow", "approve"],
    ["Deny", "deny"],
  ])("answers %s and sends the browser back to the agent", async (button, decision) => {
    const fetch = serve(PENDING);
    open();

    await userEvent.click(await screen.findByRole("button", { name: button }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith(`https://claude.ai/cb?${decision}=1`));
    expect(fetch).toHaveBeenCalledWith(
      `/api/oauth/authorizations/${ID}`,
      expect.objectContaining({ method: "POST", body: JSON.stringify({ decision }) })
    );
    expect(screen.getByRole("button", { name: "Allow" })).toBeDisabled();
  });

  it("goes straight back when the agent was already allowed", async () => {
    serve({ status: "decided", redirectUrl: "https://claude.ai/cb?code=c" });
    open();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?code=c"));
  });

  it("stays on the card with a retry when the sign-in check fails, without restarting Yahoo", async () => {
    auth.state = {
      user: null,
      isLoading: false,
      error: new ApiError("AUTH_UNAVAILABLE", "Sign-in isn't responding right now.", 503, "req-9"),
      retry: vi.fn(),
    };
    serve(PENDING);
    open();

    expect(
      await screen.findByRole("heading", { name: "Sign-in isn't working right now" })
    ).toBeVisible();
    expect(screen.getByText(/Nothing was approved/)).toBeInTheDocument();
    expect(screen.getByText("See more")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it("shows a generic retry, never league wording, when the check is refused", async () => {
    auth.state = {
      user: null,
      isLoading: false,
      error: new ApiError("FORBIDDEN", "no", 403, "req-9"),
      retry: vi.fn(),
    };
    serve(PENDING);
    open();

    expect(await screen.findByRole("heading", { name: "Something went wrong" })).toBeVisible();
    expect(screen.getByText(/Nothing was approved/)).toBeInTheDocument();
    expect(screen.queryByText(/isn't available/)).not.toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it("starts Yahoo sign-in and comes back here when nobody is signed in", async () => {
    auth.state = { user: null, isLoading: false, error: null, retry: vi.fn() };
    const fetch = serve(PENDING);
    open();

    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        `/api/auth/yahoo?next=${encodeURIComponent(`/oauth/consent?authorization_id=${ID}`)}`
      )
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("waits while the session loads", () => {
    auth.state = { user: null, isLoading: true, error: null, retry: vi.fn() };
    serve(PENDING);
    open();
    expect(screen.getByText("Loading the agent's request")).toBeVisible();
    expect(assign).not.toHaveBeenCalled();
  });

  it("says when the link is incomplete", () => {
    open("?authorization_id=BAD");
    expect(screen.getByRole("alert")).toHaveTextContent("Start connecting again from your agent.");
  });

  it("says when the request expired or was already answered", async () => {
    serve({ code: "NOT_FOUND", message: "x", requestId: "r" }, 404);
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("expired or was already answered");
  });

  it("says when the request can't be read for another reason", async () => {
    serve({ code: "INTERNAL_ERROR", message: "x", requestId: "r" }, 500);
    open();
    expect(await screen.findByRole("alert")).not.toHaveTextContent("expired");
  });

  it("says when an answer fails, and lets the user try again", async () => {
    serve(PENDING);
    open();
    await screen.findByRole("button", { name: "Allow" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: "INTERNAL_ERROR", message: "x", requestId: "r" }, 500))
    );

    await userEvent.click(screen.getByRole("button", { name: "Allow" }));

    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByRole("button", { name: "Allow" })).toBeEnabled();
    expect(assign).not.toHaveBeenCalled();
  });

  describe("without agent access (FAN-211)", () => {
    beforeEach(() => {
      auth.state = {
        user: { id: "u1", displayName: "Alex Kim", access: [] },
        isLoading: false,
        error: null,
        retry: vi.fn(),
      };
    });

    it("says agent access is invite-only, names the Yahoo account, and offers no Allow", async () => {
      serve(PENDING);
      open();

      expect(
        await screen.findByRole("heading", { name: "Agent access is invite-only" })
      ).toBeVisible();
      expect(screen.getByTestId("consent-invite-only")).toHaveTextContent(
        "Signed in as Alex Kim. This Yahoo account hasn't been invited to use agents with Pikachu yet."
      );
      expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
    });

    it("leaves the name out when Yahoo gave none", async () => {
      auth.state = {
        user: { id: "u1", displayName: null, access: [] },
        isLoading: false,
        error: null,
        retry: vi.fn(),
      };
      serve(PENDING);
      open();

      expect(await screen.findByTestId("consent-invite-only")).toHaveTextContent(
        /^This Yahoo account hasn't been invited/
      );
    });

    it("Close denies the sign-in, so no grant is made, and sends the browser back", async () => {
      const fetch = serve(PENDING);
      open();

      await userEvent.click(await screen.findByRole("button", { name: "Close" }));

      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?deny=1"));
      const posts = fetch.mock.calls.filter(([, init]) => init?.method === "POST");
      expect(posts).toEqual([
        [
          `/api/oauth/authorizations/${ID}`,
          expect.objectContaining({ body: JSON.stringify({ decision: "deny" }) }),
        ],
      ]);
      expect(screen.getByRole("button", { name: "Close" })).toBeDisabled();
    });

    it("still goes straight back when the request was already decided", async () => {
      serve({ status: "decided", redirectUrl: "https://claude.ai/cb?code=c" });
      open();
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?code=c"));
    });
  });
});
