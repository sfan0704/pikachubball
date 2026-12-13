import { useMemo } from "react";
import { useDeleteAccount } from "@/api/hooks";
import type { AccountActions } from "./AccountControls";
import { removalDestination } from "./removal";

/**
 * The account controls' action wired to the API. Deleting ends the session, so it
 * leaves for the sign-in page with a full load that drops every cached screen.
 */
export function useAccountActions(): AccountActions {
  const remove = useDeleteAccount();
  return useMemo(
    () => ({
      deleteData: async () => {
        const result = await remove.mutateAsync();
        window.location.assign(removalDestination(result));
        return result;
      },
    }),
    [remove]
  );
}
