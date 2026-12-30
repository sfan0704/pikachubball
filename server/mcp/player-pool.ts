/**
 * Paging through a league's player pool, which Yahoo lists 25 players a page:
 * one filled page for a search, or the pool to its end for a ranking. Both
 * take the most Yahoo pages they may read, since each page is a Yahoo call.
 */
import type { PlayerListResponse } from "../../shared/api/daily-stats";
import { fillPage, PLAYER_PAGE_SIZE, type FilledPage, type PageCursor } from "../../shared/domain";
import { listPlayers, type DailyStatsAccess } from "../services/daily-stats-service";

/** One player of the pool, as Yahoo's list gives them. */
export type PoolPlayer = PlayerListResponse["players"][number];

/** Which players Yahoo lists and in what order; the start is the paging's own. */
export type PoolQuery = Omit<Parameters<typeof listPlayers>[2], "start">;

/** How a pool page is filled: where it starts, which rows count, and the most Yahoo pages to read. */
export interface PageFilling {
  readonly cursor: PageCursor;
  readonly passes: (row: PoolPlayer) => boolean;
  readonly maxPages: number;
}

/** The pool read from its first page, and whether that reached the last one. */
export interface PoolRead {
  /** In Yahoo's order, each player once. */
  readonly players: readonly PoolPlayer[];
  /** False when the page limit stopped the read, so more players may exist. */
  readonly complete: boolean;
  readonly fetchedAt: readonly string[];
}

/** Yahoo pages asked for at once when reading the whole pool; past its end, at most this many less one are wasted. */
const PAGES_AT_ONCE = 4;

/** `count` Yahoo pages in a row, read at the same time. */
function readPages(
  access: DailyStatsAccess,
  leagueKey: string,
  query: PoolQuery,
  { start, count }: { start: number; count: number }
): Promise<PlayerListResponse[]> {
  return Promise.all(
    Array.from({ length: count }, (_, index) =>
      listPlayers(access, leagueKey, { ...query, start: start + index * PLAYER_PAGE_SIZE })
    )
  );
}

/** Reads Yahoo's pages from the cursor until the filled page is known, at most `maxPages`. */
export async function fillPoolPage(
  access: DailyStatsAccess,
  leagueKey: string,
  query: PoolQuery,
  { cursor, passes, maxPages }: PageFilling
): Promise<{ page: FilledPage<PoolPlayer>; fetchedAt: string[] }> {
  const pages: PlayerListResponse[] = [];
  for (;;) {
    const result = fillPage(pages, cursor, passes, maxPages);
    if (result.kind === "filled") {
      return { page: result.page, fetchedAt: pages.map((page) => page.fetchedAt) };
    }
    const start = cursor.start + pages.length * PLAYER_PAGE_SIZE;
    const count = result.pages - pages.length;
    pages.push(...(await readPages(access, leagueKey, query, { start, count })));
  }
}

/** Reads the pool from its first page to its last, or to `maxPages`, and says which it was. */
export async function readPool(
  access: DailyStatsAccess,
  leagueKey: string,
  query: PoolQuery,
  maxPages: number
): Promise<PoolRead> {
  const pages: PlayerListResponse[] = [];
  let complete = false;
  while (!complete && pages.length < maxPages) {
    const start = pages.length * PLAYER_PAGE_SIZE;
    const count = Math.min(PAGES_AT_ONCE, maxPages - pages.length);
    pages.push(...(await readPages(access, leagueKey, query, { start, count })));
    complete = pages.some((page) => !page.hasMore);
  }
  // Ownership can change between pages and shift the list, so a player may come twice.
  const byKey = new Map<string, PoolPlayer>();
  for (const row of pages.flatMap((page) => page.players)) {
    if (!byKey.has(row.player.playerKey)) {
      byKey.set(row.player.playerKey, row);
    }
  }
  return {
    players: [...byKey.values()],
    complete,
    fetchedAt: pages.map((page) => page.fetchedAt),
  };
}
