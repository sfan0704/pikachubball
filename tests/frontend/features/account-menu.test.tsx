/**
 * @vitest-environment happy-dom
 */
import { render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountMenu } from "../../../client/src/features/account/AccountMenu";

const { logout, deleteData, me } = vi.hoisted(() => ({
  logout: vi.fn(),
  deleteData: vi.fn(),
  me: { isAdmin: false },
}));

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ logout }) }));
vi.mock("@/api/hooks", () => ({ useMe: () => ({ data: me }) }));
vi.mock("../../../client/src/features/account/useAccountActions", () => ({
  useAccountActions: () => ({ deleteData }),
}));
vi.mock("../../../client/src/features/account/AgentsDialog", () => ({
  AgentsDialog: ({ open, returnFocus }: { open: boolean; returnFocus: () => void }) =>
    open ? (
      <div role="dialog" aria-label="Agents">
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
