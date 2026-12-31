import type { ActionsReport } from "@shared/api/daily-report";
import { useActionsReport } from "@/api/daily-report-hooks";
import { usePunts, useSavePunts } from "@/api/punts-hooks";
import type { DatasetQuery } from "@/features/daily-stats/DatasetState";

/**
 * This week's report ranked without the user's punts, and the saving of them;
 * idle unless `enabled`. The ranking is costly to read, so it waits for the
 * saved punts. A new choice counts at once, and still counts for this visit
 * when saving it failed.
 */
export function useWeekReport(leagueKey: string, teamKey: string, enabled: boolean) {
  const saved = usePunts(leagueKey, teamKey, enabled);
  const savePunts = useSavePunts(leagueKey, teamKey);
  const unsaved = savePunts.isPending || savePunts.isError ? savePunts.variables : undefined;
  const punts = unsaved ?? saved.data?.statIds ?? null;
  const known = saved.data !== undefined;
  const actions = useActionsReport(leagueKey, teamKey, punts ?? [], enabled && known);
  const query: DatasetQuery<ActionsReport> = known
    ? actions
    : { data: undefined, error: saved.error, refetch: saved.refetch };
  return { query, actions, punts, savePunts };
}
