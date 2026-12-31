import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ReportSectionName } from "@shared/api/daily-report";
import { getActionsReport, getPlayersReport } from "./daily-stats-endpoints";
import { freshQuery } from "./fresh-query";
import { useFreshness } from "./freshness";
import { queryKeys } from "./query-keys";

/**
 * The report's actions with the rankings leaving `punts` (stat ids) out; idle
 * unless `enabled`. While other punts load, the last report stays: only its
 * rankings and drop signals depend on them (`isPlaceholderData` says so).
 */
export function useActionsReport(
  leagueKey: string,
  teamKey: string,
  punts: readonly string[],
  enabled: boolean
) {
  return useQuery({
    ...freshQuery(
      useFreshness(),
      queryKeys.dailyReport(leagueKey, teamKey, "actions", punts),
      enabled
        ? {
            dataset: { kind: "dailyReport" },
            fetch: (signal) => getActionsReport(leagueKey, teamKey, punts, signal),
          }
        : null
    ),
    placeholderData: keepPreviousData,
  });
}

/** The report on the team's own players, or on this week's opponent's; idle unless `enabled`. */
export function usePlayersReport(
  leagueKey: string,
  teamKey: string,
  section: Exclude<ReportSectionName, "actions">,
  enabled: boolean
) {
  return useQuery(
    freshQuery(
      useFreshness(),
      queryKeys.dailyReport(leagueKey, teamKey, section, []),
      enabled
        ? {
            dataset: { kind: "dailyReport" },
            fetch: (signal) => getPlayersReport(leagueKey, teamKey, section, signal),
          }
        : null
    )
  );
}
