import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ChangeAccessEndRequest, Feature, GrantAccessRequest } from "@shared/api/admin";
import {
  changeAccessEnd,
  getAdminActivity,
  getAdminPeople,
  grantAccess,
  revokeAccess,
} from "./admin-endpoints";
import { queryKeys } from "./query-keys";

/** The People tab's list: everyone, or the people in one of the admin's leagues. */
export function useAdminPeople(leagueKey: string | null) {
  return useQuery({
    queryKey: queryKeys.adminPeople(leagueKey),
    queryFn: ({ signal }) => getAdminPeople(leagueKey, signal),
  });
}

/** The Activity tab's list; read only while the tab shows. */
export function useAdminActivity(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.adminActivity,
    queryFn: ({ signal }) => getAdminActivity(signal),
    enabled,
  });
}

/** Every admin change refreshes both lists. */
function useAdminChange<T>(change: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.admin }),
  });
}

/** Grants a feature to the ticked people. */
export function useGrantAccess() {
  return useAdminChange((request: GrantAccessRequest) => grantAccess(request));
}

/** Changes when one person's grant ends. */
export function useChangeAccessEnd() {
  return useAdminChange(
    ({ userId, request }: { userId: string; request: ChangeAccessEndRequest }) =>
      changeAccessEnd(userId, request)
  );
}

/** Removes one person's grant. */
export function useRevokeAccess() {
  return useAdminChange(({ userId, feature }: { userId: string; feature: Feature }) =>
    revokeAccess(feature, userId)
  );
}
