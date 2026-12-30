/**
 * @vitest-environment happy-dom
 */
import { render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountMenu } from "../../../client/src/features/account/AccountMenu";

const { logout, deleteData, me, agents, agentsRead } = vi.hoisted(() => ({
  logout: vi.fn(),
  deleteData: vi.fn(),
  me: { isAdmin: false, access: ["agent_connector"] as string[] },
  agents: { list: [] as { clientId: string }[] },
  agentsRead: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ logout }) }));
vi.mock("@/api/hooks", () => ({
  useMe: () => ({ data: me }),
  useAgents: (enabled: boolean) => {
    agentsRead(enabled);
    return { data: enabled ? { agents: agents.list } : undefined };
  },
}));
vi.mock("../../../client/src/features/account/useAccountActions", () => ({
  useAccountActions: () => ({ deleteData }),
}));
vi.mock("../../../client/src/features/account/AgentsDialog", () => ({
  AgentsDialog: ({
    open,
    canConnect,
    returnFocus,
  }: {
    open: boolean;
    canConnect: boolean;
    returnFocus: () => void;
  }) =>
    open ? (
      <div role="dialog" aria-label="Agents">
        {canConnect ? "can connect" : "disconnect only"}
        <button onClick={returnFocus}>Done</button>
      </div>
    ) : null,
}));

async function openMenu() {
  await userEvent.click(screen.getByRole("button", { name: "Account" }));
  return screen.findByRole("menu", { name: "Account" });
}

describe("AccountMenu", () => {
  beforeEach(() => {
    me.isAdmin = false;
    me.access = ["agent_connector"];
    agents.list = [];
    agentsRead.mockReset();
    logout.mockReset().mockResolvedValue(undefined);
    deleteData.mockReset().mockResolvedValue({ revokedAtYahoo: true });
  });

  it("offers Agents, Sign out and Delete my data, and signs out", async () => {
    render(<AccountMenu />);

    const menu = await openMenu();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Agents",
      "Sign out",
      "Delete my data",
    ]);
    expect(menu).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));

    expect(logout).toHaveBeenCalledOnce();
    expect(deleteData).not.toHaveBeenCalled();
  });

  it("offers Agents with access, without reading the agent list", async () => {
    render(<AccountMenu />);
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Agents" }));

    expect(await screen.findByRole("dialog", { name: "Agents" })).toHaveTextContent("can connect");
    expect(agentsRead).not.toHaveBeenCalledWith(true);
  });

  it("offers Agents without access only to disconnect agents still connected", async () => {
    me.access = [];
    agents.list = [{ clientId: "6f1c3a52-0d55-4c8e-9a43-1f8d2b7e9a10" }];
    render(<AccountMenu />);
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Agents" }));

    expect(await screen.findByRole("dialog", { name: "Agents" })).toHaveTextContent(
      "disconnect only"
    );
  });

  it("hides Agents without access and with no agents connected", async () => {
    me.access = [];
    render(<AccountMenu />);
    await openMenu();

    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Sign out",
      "Delete my data",
    ]);
  });

  it("asks before deleting, and cancelling returns focus to the Account button", async () => {
    render(<AccountMenu />);
    await openMenu();

    await userEvent.click(screen.getByRole("menuitem", { name: "Delete my data" }));
    expect(await screen.findByRole("alertdialog", { name: "Delete your data?" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Account" })).toHaveFocus());
    expect(deleteData).not.toHaveBeenCalled();
  });

  it("opens Agents in its own dialog, which hands focus back to the Account button", async () => {
    render(<AccountMenu />);
    await openMenu();

    await userEvent.click(screen.getByRole("menuitem", { name: "Agents" }));
    expect(await screen.findByRole("dialog", { name: "Agents" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.getByRole("button", { name: "Account" })).toHaveFocus();
  });

  it("deletes once confirmed", async () => {
    render(<AccountMenu />);
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete my data" }));

    await userEvent.click(await screen.findByRole("button", { name: "Delete my data" }));

    expect(deleteData).toHaveBeenCalledOnce();
  });

  it("shows Admin only to the admin, and opens the console", async () => {
    me.isAdmin = true;
    const location = memoryLocation({ path: "/", record: true });
    render(
      <Router hook={location.hook}>
        <AccountMenu />
      </Router>
    );
    await openMenu();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Agents",
      "Admin",
      "Sign out",
      "Delete my data",
    ]);

    await userEvent.click(screen.getByRole("menuitem", { name: "Admin" }));

    expect(location.history).toEqual(["/", "/admin"]);
  });

  it("tells the admin that deleting closes the console", async () => {
    me.isAdmin = true;
    render(<AccountMenu />);
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete my data" }));

    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "the admin console closes until the admin runbook adds your new account"
    );
  });

  it("never tells anyone else about the console", async () => {
    render(<AccountMenu />);
    await openMenu();
    expect(screen.queryByRole("menuitem", { name: "Admin" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete my data" }));

    expect(await screen.findByRole("alertdialog")).not.toHaveTextContent("admin");
  });
});
