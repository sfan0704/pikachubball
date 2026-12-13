/**
 * @vitest-environment happy-dom
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  AccountControls,
  type AccountActions,
} from "../../../client/src/features/account/AccountControls";
import { ApiError } from "../../../client/src/api/errors";

function setup(overrides: Partial<AccountActions> = {}) {
  const actions: AccountActions = {
    deleteData: vi.fn().mockResolvedValue({ revokedAtYahoo: true }),
    ...overrides,
  };
  render(<AccountControls actions={actions} />);
  return actions;
}

async function confirmDeletion() {
  await userEvent.click(screen.getByRole("button", { name: "Delete my data" }));
  await userEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete my data" })
  );
}

describe("delete my data", () => {
  it("offers one removal: no separate Yahoo disconnect", () => {
    setup();

    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Delete my data" })).toBeInTheDocument();
  });

  it("says in plain words what goes and how to come back, and does nothing until confirmed", async () => {
    const actions = setup();

    await userEvent.click(screen.getByRole("button", { name: "Delete my data" }));

    const dialog = screen.getByRole("alertdialog", { name: "Delete your data?" });
    expect(dialog).toHaveTextContent("removes Pikachu Basketball's access to your Yahoo account");
    expect(dialog).toHaveTextContent("deletes your leagues and saved choices, and signs you out");
    expect(dialog).toHaveTextContent("sign in with Yahoo again any time to start fresh");
    expect(actions.deleteData).not.toHaveBeenCalled();
  });

  it("does nothing when the confirmation is cancelled", async () => {
    const actions = setup();
    await userEvent.click(screen.getByRole("button", { name: "Delete my data" }));

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete my data" })).toBeInTheDocument();
    expect(actions.deleteData).not.toHaveBeenCalled();
  });

  it("deletes on confirmation and reports that Yahoo revoked the access", async () => {
    const actions = setup();

    await confirmDeletion();

    expect(actions.deleteData).toHaveBeenCalledOnce();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Your data was deleted. Access was revoked at Yahoo."
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("tells the user to remove the app at Yahoo when Yahoo did not confirm", async () => {
    setup({ deleteData: vi.fn().mockResolvedValue({ revokedAtYahoo: false }) });

    await confirmDeletion();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Yahoo did not confirm the revocation"
    );
  });

  it("shows why it failed and keeps the confirmation open to try again", async () => {
    setup({
      deleteData: vi.fn().mockRejectedValue(new ApiError("YAHOO_UNAVAILABLE", "x", 503, "r")),
    });

    await confirmDeletion();

    expect(await screen.findByRole("alert")).toHaveTextContent("Yahoo Fantasy isn't responding");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("disables the confirmation's buttons while the deletion is running", async () => {
    let finish: (value: { revokedAtYahoo: boolean }) => void = () => undefined;
    setup({
      deleteData: vi.fn(
        () => new Promise<{ revokedAtYahoo: boolean }>((resolve) => (finish = resolve))
      ),
    });

    await confirmDeletion();

    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByRole("button", { name: "Delete my data" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    finish({ revokedAtYahoo: true });
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });
});
