/**
 * Filling a Players page with matches. Yahoo can't filter on NBA team,
 * schedule or games left, so the screen reads Yahoo's pages of 25 in order
 * and keeps the players that pass, until it has a page of 25 matches, Yahoo's
 * list ends, or it has read the most Yahoo pages one page shown may cost.
 */
import { PLAYER_PAGE_SIZE, type PlayerListResponse } from "@shared/api/daily-stats";
import type { ListedPlayer } from "./players-model";

/** The most Yahoo list pages (200 players) one page shown may read: a cap on Yahoo calls. */
export const MAX_YAHOO_PAGES = 8;

/** Where a page shown starts: a Yahoo page, and how many of its matches the page before already showed. */
export interface PageCursor {
  /** The Yahoo page's start, a multiple of 25. */
  readonly start: number;
  readonly skip: number;
}

/** Yahoo's first page, nothing skipped. */
export const FIRST_PAGE: PageCursor = { start: 0, skip: 0 };

/** One page shown: its matches in Yahoo's order, the Yahoo players it covers, and where the next page starts. */
export interface FilledPage {
  readonly rows: readonly ListedPlayer[];
  /** Yahoo list positions, from 1: the first row's (or the first checked when none match) to the last checked. */
  readonly first: number;
  readonly last: number;
  /** Where Next 25 starts; null at the end of Yahoo's list. */
  readonly next: PageCursor | null;
  /** Every player read for the page, matching or not. */
  readonly read: readonly ListedPlayer[];
  /** How many Yahoo pages, from the cursor's, the page read. */
  readonly pages: number;
}

/** Either the filled page, or how many Yahoo pages from the cursor to request to fill it. */
export type FillResult =
  | { readonly kind: "filled"; readonly page: FilledPage }
  | { readonly kind: "needs"; readonly pages: number };

interface Match {
  readonly row: ListedPlayer;
  /** The player's Yahoo list position, from 1. */
  readonly position: number;
}

/**
 * How many Yahoo pages to have requested when `loaded` pages gave `found`
 * matches: enough for the rest at the rate seen so far, but at most double
 * what loaded, so a sparse filter takes a few round trips rather than one per
 * page, and a short list isn't read far past its end.
 */
function pagesWanted(loaded: number, found: number, maxPages: number): number {
  if (loaded === 0) {
    return 1;
  }
  const more = found === 0 ? loaded : Math.ceil(((PLAYER_PAGE_SIZE - found) * loaded) / found);
  return Math.min(maxPages, loaded + Math.min(loaded, Math.max(1, more)));
}

function matchesOf(page: PlayerListResponse, passes: (row: ListedPlayer) => boolean): Match[] {
  return page.players
    .map((row, index) => ({ row, position: page.start + index + 1 }))
    .filter(({ row }) => passes(row));
}

function filled(
  pages: number,
  shown: readonly Match[],
  read: readonly ListedPlayer[],
  cursor: PageCursor,
  { last, next }: PageEnd
): FillResult {
  const first = shown[0]?.position ?? cursor.start + 1;
  const rows = shown.map(({ row }) => row);
  return { kind: "filled", page: { rows, first, last, next, read, pages } };
}

/**
 * Fills the page that starts at `cursor` from Yahoo's pages read so far, the
 * first of them at the cursor's start. Without filters every player passes,
 * so one Yahoo page fills it, as before. `maxPages` 1 reads no further pages,
 * for when filling can't help (the schedule hasn't arrived, or no team fits).
 */
export function fillPage(
  pages: readonly (PlayerListResponse | undefined)[],
  cursor: PageCursor,
  passes: (row: ListedPlayer) => boolean,
  maxPages: number = MAX_YAHOO_PAGES
): FillResult {
  const shown: Match[] = [];
  const read: ListedPlayer[] = [];
  for (let index = 0; ; index++) {
    const page = pages[index];
    if (page === undefined) {
      const wanted = pagesWanted(index, shown.length, maxPages);
      return { kind: "needs", pages: Math.max(pages.length, wanted) };
    }
    read.push(...page.players);
    const next = addPage(shown, page, index === 0 ? cursor.skip : 0, passes);
    if (next !== "more" || index + 1 >= maxPages) {
      const end = next === "more" ? afterPage(page) : next;
      return filled(index + 1, shown, read, cursor, end);
    }
  }
}

/** Where the page after `page` starts. */
function afterPage(page: PlayerListResponse): PageEnd {
  const last = page.start + page.players.length;
  return { last, next: page.hasMore ? { start: page.start + PLAYER_PAGE_SIZE, skip: 0 } : null };
}

/** The last Yahoo position a page covers, and where Next 25 starts (null at the end of Yahoo's list). */
interface PageEnd {
  readonly last: number;
  readonly next: PageCursor | null;
}

/**
 * Adds one Yahoo page's matches, after the first `skip` of them, to the page
 * shown. Returns where the page shown ends when this Yahoo page fills it or
 * ends Yahoo's list, or "more" when the next Yahoo page is needed.
 */
function addPage(
  shown: Match[],
  page: PlayerListResponse,
  skip: number,
  passes: (row: ListedPlayer) => boolean
): PageEnd | "more" {
  const matches = matchesOf(page, passes).slice(skip);
  const room = PLAYER_PAGE_SIZE - shown.length;
  shown.push(...matches.slice(0, room));
  if (matches.length > room) {
    // Full mid-way through this Yahoo page: Next 25 picks up the rest of its matches.
    const last = shown[shown.length - 1]?.position ?? page.start;
    return { last, next: { start: page.start, skip: skip + room } };
  }
  return shown.length === PLAYER_PAGE_SIZE || !page.hasMore ? afterPage(page) : "more";
}
