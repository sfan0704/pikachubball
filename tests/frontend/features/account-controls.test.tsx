/**
 * @vitest-environment happy-dom
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  DeleteDataDialog,
  type AccountActions,
} from "../../../client/src/features/account/AccountControls";
import { ApiError } from "../../../client/src/api/errors";

function setup(overrides: Partial<AccountActions> = {}) {
  const actions: AccountActions = {
    deleteData: vi.fn().mockResolvedValue({ revokedAtYahoo: true }),
    ...overrides,
  };
  const onOpenChange = vi.fn();
  const returnFocus = vi.fn();
  const { rerender } = render(
    <DeleteDataDialog
      open
      onOpenChange={onOpenChange}
      actions={actions}
      returnFocus={returnFocus}
    />
  );
  const close = () =>
    rerender(
      <DeleteDataDialog
        open={false}
        onOpenChange={onOpenChange}
        actions={actions}
        returnFocus={returnFocus}
      />
    );
  return { actions, onOpenChange, returnFocus, close };
}

const confirm = () => userEvent.click(screen.getByRole("button", { name: "Delete my data" }));

describe("DeleteDataDialog", () => {
  it("says in plain words what goes and how to come back, and does nothing until confirmed", () => {
    const { actions } = setup();

    const dialog = screen.getByRole("alertdialog", { name: "Delete your data?" });
    expect(dialog).toHaveTextContent("removes Pikachu Basketball's access to your Yahoo account");
    expect(dialog).toHaveTextContent("deletes your leagues and saved choices, and signs you out");
    expect(dialog).toHaveTextContent("sign in with Yahoo again any time to start fresh");
    expect(actions.deleteData).not.toHaveBeenCalled();
  });

  it("closes without deleting when cancelled", async () => {
    const { actions, onOpenChange } = setup();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(actions.deleteData).not.toHaveBeenCalled();
  });

  it("hands focus back once it closes", async () => {
    const { returnFocus, close } = setup();

    close();

    await waitFor(() => expect(returnFocus).toHaveBeenCalledOnce());
  });

  it("deletes on confirmation and reports that Yahoo revoked the access", async () => {
    const { actions } = setup();

    await confirm();

    expect(actions.deleteData).toHaveBeenCalledOnce();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Your data was deleted. Access was revoked at Yahoo."
    );
  });

  it("tells the user to remove the app at Yahoo when Yahoo did not confirm", async () => {
    setup({ deleteData: vi.fn().mockResolvedValue({ revokedAtYahoo: false }) });

    await confirm();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Yahoo did not confirm the revocation"
    );
  });

  it("shows why it failed and stays open to try again", async () => {
    setup({
      deleteData: vi.fn().mockRejectedValue(new ApiError("YAHOO_UNAVAILABLE", "x", 503, "r")),
    });

    await confirm();

    expect(await screen.findByRole("alert")).toHaveTextContent("Yahoo Fantasy isn't responding");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("disables its buttons and can't be closed while the deletion is running", async () => {
    let finish: (value: { revokedAtYahoo: boolean }) => void = () => undefined;
    const { onOpenChange } = setup({
      deleteData: vi.fn(
        () => new Promise<{ revokedAtYahoo: boolean }>((resolve) => (finish = resolve))
      ),
    });

    await confirm();

    expect(screen.getByRole("button", { name: "Delete my data" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();
    finish({ revokedAtYahoo: true });
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });
});
