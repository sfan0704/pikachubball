import type { PlayerListQuery } from "@shared/api/daily-stats";
import type { TeamSchedule } from "@shared/domain";
import { usePlayerListPages } from "@/api/daily-stats-hooks";
import { fillPage, MAX_YAHOO_PAGES, type FilledPage, type PageCursor } from "@shared/domain";
import { noTeamFits, passesFilters, type ListedPlayer, type PageFilters } from "./players-model";

/** The page shown, filled from one or more Yahoo pages and read as one dataset. */
export interface FilledPageQuery {
  /** The filled page; undefined while a Yahoo page it needs loads or failed. */
  readonly data: FilledPage<ListedPlayer> | undefined;
  /** The first failure among the Yahoo pages, if any. */
  readonly error: Error | null;
  /** When the oldest Yahoo page's data landed, in epoch milliseconds. */
  readonly dataUpdatedAt: number;
  /** Retries the Yahoo pages that failed. */
  readonly refetch: () => Promise<unknown>;
}

/**
 * Filling only helps once the schedule is known and some NBA team fits the
 * filters; before that, or with nothing that can match, read one Yahoo page.
 */
function pagesAllowed(schedules: ReadonlyMap<string, TeamSchedule>, filters: PageFilters): number {
  const waitsForSchedule =
    schedules.size === 0 && (filters.schedule !== "any" || filters.minGamesLeft > 0);
  return waitsForSchedule || noTeamFits(schedules, filters) ? 1 : MAX_YAHOO_PAGES;
}

/** The page that starts at `cursor`, filled with players who pass the page filters. */
export function useFilledPage(
  leagueKey: string,
  query: PlayerListQuery,
  cursor: PageCursor,
  schedules: ReadonlyMap<string, TeamSchedule>,
  filters: PageFilters
): FilledPageQuery {
  const passes = ({ player }: ListedPlayer) =>
    passesFilters(player, schedules.get(player.nbaTeam), filters);
  const maxPages = pagesAllowed(schedules, filters);
  const results = usePlayerListPages(leagueKey, query, maxPages, (held) => {
    const result = fillPage(held, cursor, passes, maxPages);
    return result.kind === "filled" ? result.page.pages : result.pages;
  });
  const result = fillPage(
    results.map(({ data }) => data),
    cursor,
    passes,
    maxPages
  );
  const failed = results.filter(({ error }) => error !== null);
  const loaded = results.filter(({ data }) => data !== undefined);
  return {
    data: result.kind === "filled" ? result.page : undefined,
    error: failed[0]?.error ?? null,
    dataUpdatedAt: loaded.length === 0 ? 0 : Math.min(...loaded.map((page) => page.dataUpdatedAt)),
    refetch: () => Promise.all(failed.map((page) => page.refetch())),
  };
}
