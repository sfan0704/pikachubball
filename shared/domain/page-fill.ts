/**
 * Filling a page of players with matches. Yahoo can't filter on NBA team,
 * schedule or games left, so the Players screen and the agent connector read
 * Yahoo's pages of 25 in order and keep the players that pass, until there is
 * a page of 25 matches, Yahoo's list ends, or the most Yahoo pages one page
 * shown may cost have been read.
 */

/** Yahoo lists 25 players a page. */
export const PLAYER_PAGE_SIZE = 25;

/** One Yahoo page of a list, as the player list (D5) gives it. */
export interface ListPage<T> {
  readonly start: number;
  /** True when the page is full, so another may follow. */
  readonly hasMore: boolean;
  readonly players: readonly T[];
}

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
export interface FilledPage<T> {
  readonly rows: readonly T[];
  /** Yahoo list positions, from 1: the first row's (or the first checked when none match) to the last checked. */
  readonly first: number;
  readonly last: number;
  /** Where Next 25 starts; null at the end of Yahoo's list. */
  readonly next: PageCursor | null;
  /** Every player read for the page, matching or not. */
  readonly read: readonly T[];
  /** How many Yahoo pages, from the cursor's, the page read. */
  readonly pages: number;
}

/** Either the filled page, or how many Yahoo pages from the cursor to request to fill it. */
export type FillResult<T> =
  | { readonly kind: "filled"; readonly page: FilledPage<T> }
  | { readonly kind: "needs"; readonly pages: number };

interface Match<T> {
  readonly row: T;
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

function matchesOf<T>(page: ListPage<T>, passes: (row: T) => boolean): Match<T>[] {
  return page.players
    .map((row, index) => ({ row, position: page.start + index + 1 }))
    .filter(({ row }) => passes(row));
}

function filled<T>(
  pages: number,
  shown: readonly Match<T>[],
  read: readonly T[],
  cursor: PageCursor,
  { last, next }: PageEnd
): FillResult<T> {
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
export function fillPage<T>(
  pages: readonly (ListPage<T> | undefined)[],
  cursor: PageCursor,
  passes: (row: T) => boolean,
  maxPages: number = MAX_YAHOO_PAGES
): FillResult<T> {
  const shown: Match<T>[] = [];
  const read: T[] = [];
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
function afterPage<T>(page: ListPage<T>): PageEnd {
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
function addPage<T>(
  shown: Match<T>[],
  page: ListPage<T>,
  skip: number,
  passes: (row: T) => boolean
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
