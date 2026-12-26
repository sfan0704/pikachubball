import { describe, expect, it } from "vitest";
import type { PlayerListResponse } from "../../../shared/api/daily-stats";
import {
  FIRST_PAGE,
  fillPage,
  MAX_YAHOO_PAGES,
  type FilledPage,
  type FillResult,
} from "../../../client/src/features/daily-stats/players-fill";
import type { ListedPlayer } from "../../../client/src/features/daily-stats/players-model";

/** Yahoo's list: player n (from 1) plays for DEN when `plays(n)`, else PHX. */
function yahooList(total: number, plays: (n: number) => boolean) {
  return (start: number): PlayerListResponse => {
    const count = Math.max(0, Math.min(25, total - start));
    return {
      start,
      hasMore: start + count < total,
      fetchedAt: "2026-11-11T20:00:00.000Z",
      players: Array.from({ length: count }, (_, index): ListedPlayer => {
        const n = start + index + 1;
        return {
          player: {
            playerKey: `466.p.${n}`,
            name: `Player ${n}`,
            nbaTeam: plays(n) ? "DEN" : "PHX",
            positions: ["PG"],
            injuryToday: null,
          },
          ownership: { kind: "freeAgent" },
          rostered: { week: 10, percent: 5, change: 0 },
          rank: n,
        };
      }),
    };
  };
}

const passes = ({ player }: ListedPlayer) => player.nbaTeam === "DEN";
const everyone = () => true;

/** Loads Yahoo pages as the screen does, as many as each round asks for, and returns the filled page. */
function fillFrom(
  list: (start: number) => PlayerListResponse,
  cursor = FIRST_PAGE,
  test: (row: ListedPlayer) => boolean = passes,
  maxPages = MAX_YAHOO_PAGES
): { page: FilledPage; rounds: number[] } {
  const rounds: number[] = [];
  let pages: PlayerListResponse[] = [];
  for (;;) {
    const result: FillResult = fillPage(pages, cursor, test, maxPages);
    if (result.kind === "filled") {
      return { page: result.page, rounds };
    }
    rounds.push(result.pages);
    pages = Array.from({ length: result.pages }, (_, index) => list(cursor.start + index * 25));
  }
}

const numbers = (page: FilledPage) =>
  page.rows.map(({ player }) => Number(player.playerKey.split(".")[2]));

describe("filling a Players page", () => {
  it("reads one Yahoo page when nothing is filtered, as before", () => {
    const list = yahooList(44, () => false);
    const first = fillFrom(list, FIRST_PAGE, everyone);
    expect(first.rounds).toEqual([1]);
    expect(first.page).toMatchObject({
      first: 1,
      last: 25,
      next: { start: 25, skip: 0 },
      pages: 1,
    });
    const second = fillFrom(list, { start: 25, skip: 0 }, everyone);
    expect(second.page).toMatchObject({ first: 26, last: 44, next: null, pages: 1 });
    expect(second.page.rows).toHaveLength(19);
  });

  it("puts a few matches from each Yahoo page on one page (FAN-166)", () => {
    // 4 matches in players 1–25 and 3 in 26–44, as Howard saw on Tonight.
    const tonight = new Set([2, 9, 15, 20, 27, 33, 40]);
    const { page } = fillFrom(yahooList(44, (n) => tonight.has(n)));
    expect(numbers(page)).toEqual([...tonight]);
    expect(page).toMatchObject({ first: 2, last: 44, next: null, pages: 2 });
    expect(page.read).toHaveLength(44);
  });

  it("stops at 25 matches mid-way through a Yahoo page, and the next page picks up from there", () => {
    const list = yahooList(500, (n) => n % 3 === 0);
    const first = fillFrom(list);
    expect(numbers(first.page)).toEqual(Array.from({ length: 25 }, (_, i) => (i + 1) * 3));
    expect(first.page).toMatchObject({ first: 3, last: 75, next: { start: 75, skip: 0 } });

    // 19 matches in players 1–25, then the 25th match is player 33, the 6th of 26–50.
    const most = yahooList(500, (n) => n % 4 !== 0);
    const one = fillFrom(most);
    expect(one.page.rows).toHaveLength(25);
    expect(one.page).toMatchObject({ last: 33, next: { start: 25, skip: 6 } });
    const two = fillFrom(most, { start: 25, skip: 6 });
    expect(numbers(two.page)[0]).toBe(34);
    expect(two.page.first).toBe(34);
  });

  it("never reads more than the cap, and Next carries on after the last player checked", () => {
    // One match in 100 players: the cap of 8 pages finds two.
    const list = yahooList(1000, (n) => n % 100 === 0);
    const { page, rounds } = fillFrom(list);
    expect(Math.max(...rounds)).toBe(MAX_YAHOO_PAGES);
    expect(numbers(page)).toEqual([100, 200]);
    expect(page).toMatchObject({ last: 200, next: { start: 200, skip: 0 }, pages: 8 });
  });

  it("asks for at most double the pages it has, sized from the matches so far", () => {
    const { rounds } = fillFrom(yahooList(1000, (n) => n % 10 === 0));
    // 2 matches a Yahoo page: 1, then 2, 4 and 8 pages.
    expect(rounds).toEqual([1, 2, 4, 8]);
    // 20 matches in the first page need just one more.
    expect(fillFrom(yahooList(1000, (n) => n % 5 !== 0)).rounds).toEqual([1, 2]);
  });

  it("reads no further page when only one is allowed", () => {
    const { page, rounds } = fillFrom(
      yahooList(100, () => false),
      FIRST_PAGE,
      passes,
      1
    );
    expect(rounds).toEqual([1]);
    expect(page.rows).toHaveLength(0);
    expect(page).toMatchObject({ first: 1, last: 25, next: { start: 25, skip: 0 } });
  });

  it("ends at the end of Yahoo's list with whatever matched", () => {
    const { page } = fillFrom(yahooList(30, () => false));
    expect(page).toMatchObject({ first: 1, last: 30, next: null, pages: 2 });
  });
});
