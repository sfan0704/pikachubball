import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PuntsResponse } from "@shared/api/punts";
import { getPunts, savePunts } from "./endpoints";
import { queryKeys } from "./query-keys";

/**
 * The punts the user saved for a team; idle unless `enabled`. Read again when
 * the screen is shown or the tab regains focus, since another device may have
 * changed them.
 */
export function usePunts(leagueKey: string, teamKey: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.punts(leagueKey, teamKey),
    queryFn: ({ signal }) => getPunts(leagueKey, teamKey, signal),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

/** Saves the user's punts for a team and shows what is now stored. */
export function useSavePunts(leagueKey: string, teamKey: string) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.punts(leagueKey, teamKey);
  return useMutation({
    // Another team starts afresh, without this one's unsaved choice.
    mutationKey: queryKey,
    mutationFn: (statIds: readonly string[]) => savePunts(leagueKey, teamKey, statIds),
    // A read already on its way would put the old choice back.
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (punts) => queryClient.setQueryData<PuntsResponse>(queryKey, punts),
  });
}
