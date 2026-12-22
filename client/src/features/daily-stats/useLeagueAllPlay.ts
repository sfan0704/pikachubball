import { useMemo } from "react";
import type { CountedPeriod, TeamTable } from "@shared/domain";
import { useSeasonWeekTables } from "@/api/hooks";
import { seasonPeriod, weekPeriod } from "./league-standings-model";

/** All-play and luck records for a table's period, as League needs them: ready, still loading, or failed. */
export interface AllPlayState {
  /** All-play, the records luck uses and the skipped weeks; null while the season's weeks load or after one failed. */
  readonly period: CountedPeriod | null;
  readonly error: Error | null;
  readonly retry: () => void;
}

/**
 * A week's all-play comes from its own table. The season's adds up every
 * week's table, which loads only while something on screen needs it; the
 * weeks are cached, so the standings, a team sheet and the ⓘ share one load.
 */
export function useLeagueAllPlay(table: TeamTable, leagueKey: string): AllPlayState {
  const season = table.scope.kind === "season";
  const { startWeek, currentWeek } = table.settings;
  const weeks = useSeasonWeekTables(
    season ? leagueKey : null,
    season ? { startWeek, currentWeek } : null
  );
  const period = useMemo(() => {
    if (!season) {
      return weekPeriod(table);
    }
    return weeks.data ? seasonPeriod(table, weeks.data) : null;
  }, [season, table, weeks.data]);
  return {
    period,
    error: season ? weeks.error : null,
    retry: () => void weeks.refetch(),
  };
}
