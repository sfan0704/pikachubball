/**
 * @vitest-environment happy-dom
 */
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountActions } from "../../../client/src/features/account/useAccountActions";

const { deleteMutate } = vi.hoisted(() => ({ deleteMutate: vi.fn() }));

vi.mock("@/api/hooks", () => ({
  useDeleteAccount: () => ({ mutateAsync: deleteMutate }),
}));

describe("useAccountActions", () => {
  beforeEach(() => {
    deleteMutate.mockResolvedValue({ revokedAtYahoo: true });
    vi.spyOn(window.location, "assign").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("deletes the data and then leaves for the sign-in page with the result", async () => {
    deleteMutate.mockResolvedValue({ revokedAtYahoo: false });
    const { result } = renderHook(() => useAccountActions());

    const returned = await result.current.deleteData();

    expect(deleteMutate).toHaveBeenCalledOnce();
    expect(returned).toEqual({ revokedAtYahoo: false });
    expect(window.location.assign).toHaveBeenCalledWith("/auth?removed=delete&revoked=false");
  });

  it("stays on the page when the deletion fails", async () => {
    deleteMutate.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useAccountActions());

    await expect(result.current.deleteData()).rejects.toThrow("offline");

    expect(window.location.assign).not.toHaveBeenCalled();
  });
});
