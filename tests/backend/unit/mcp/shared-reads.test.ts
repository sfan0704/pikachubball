import { describe, expect, it, vi } from "vitest";
import { FIRST_PAGE, missingLine } from "../../../../shared/domain";
import { gamesOnDate, readGameLogs } from "../../../../server/mcp/game-logs";
import { fillPoolPage, readPool, type PoolQuery } from "../../../../server/mcp/player-pool";
import type { DailyStatsAccess } from "../../../../server/services/daily-stats-service";

const LEAGUE = "466.l.1";
const AT = "2026-11-11T20:00:00.000Z";
const QUERY: PoolQuery = { status: "available", sort: "actualRank", rankPeriod: "season" };

/** Daily-stats access for an owned league whose source has only the given reads. */
function accessWith(source: object): DailyStatsAccess {
  return {
    storage: { ownsLeague: async () => true },
    clock: { now: () => Date.parse(AT) },
    source,
  } as unknown as DailyStatsAccess;
}

const row = (id: number) => ({ player: { playerKey: `466.p.${id}` } });

/** A pool of `size` players in pages of 25. */
function poolOf(size: number) {
  const listPlayers = vi.fn(async (_key: string, { start }: { start: number }) => {
    const count = Math.max(0, Math.min(25, size - start));
    return {
      start,
      hasMore: count === 25,
      players: Array.from({ length: count }, (_, index) => row(start + index + 1)),
    };
  });
  return { listPlayers, access: accessWith({ listPlayers }) };
}

describe("readPool", () => {
  it("reads to the end of the pool, past 8 pages, and says so", async () => {
    const { access, listPlayers } = poolOf(540);
    const pool = await readPool(access, LEAGUE, QUERY, 40);
    expect(pool.complete).toBe(true);
    expect(pool.players.map(({ player }) => player.playerKey)).toEqual(
      Array.from({ length: 540 }, (_, index) => `466.p.${index + 1}`)
    );
    // The pool is 22 pages; pages are read 4 at a time.
    expect(listPlayers).toHaveBeenCalledTimes(24);
  });

  it("stops at the page limit and says the pool wasn't read to its end", async () => {
    const { access, listPlayers } = poolOf(540);
    const pool = await readPool(access, LEAGUE, QUERY, 6);
    expect(pool.complete).toBe(false);
    expect(pool.players).toHaveLength(150);
    expect(listPlayers).toHaveBeenCalledTimes(6);
  });

  it("is complete when the last page is full and the next one empty", async () => {
    const pool = await readPool(poolOf(100).access, LEAGUE, QUERY, 5);
    expect(pool).toMatchObject({ complete: true });
    expect(pool.players).toHaveLength(100);
  });

  it("lists a player once when Yahoo's list shifts between pages", async () => {
    const listPlayers = async (_key: string, { start }: { start: number }) => ({
      start,
      hasMore: start === 0,
      players: start === 0 ? Array.from({ length: 25 }, (_, id) => row(id)) : [row(24), row(25)],
    });
    const pool = await readPool(accessWith({ listPlayers }), LEAGUE, QUERY, 2);
    expect(pool.players).toHaveLength(26);
  });
});

describe("readPool when a page fails", () => {
  const failingFrom =
    (from: number) =>
    async (_key: string, { start }: { start: number }) => {
      if (start >= from) {
        throw new Error("Yahoo failed");
      }
      return {
        start,
        hasMore: true,
        players: Array.from({ length: 25 }, (_, id) => row(start + id)),
      };
    };

  it("keeps what it read and says the pool isn't complete", async () => {
    const access = accessWith({ listPlayers: failingFrom(125) });
    const pool = await readPool(access, LEAGUE, QUERY, 40);
    expect(pool.complete).toBe(false);
    expect(pool.players).toHaveLength(125);
  });

  it("fails when no page could be read", async () => {
    const access = accessWith({ listPlayers: failingFrom(0) });
    await expect(readPool(access, LEAGUE, QUERY, 40)).rejects.toThrow("Yahoo failed");
  });
});

describe("fillPoolPage", () => {
  it("reads no more Yahoo pages than its limit", async () => {
    const { access, listPlayers } = poolOf(540);
    const filling = { cursor: FIRST_PAGE, passes: () => false, maxPages: 3 };
    const { page } = await fillPoolPage(access, LEAGUE, QUERY, filling);
    expect(listPlayers).toHaveBeenCalledTimes(3);
    expect(page.next).toEqual({ start: 75, skip: 0 });
  });
});

describe("readGameLogs", () => {
  const game = (date: string) => ({ date, line: missingLine("didNotPlay") });
  const getGameLogs = vi.fn(async (_key: string, keys: readonly string[]) => ({
    players: keys.map((playerKey) => ({ playerKey, games: [game("2026-11-09")] })),
  }));

  it("reads at most 50 players a request, and gives any date from the one read", async () => {
    const keys = Array.from({ length: 60 }, (_, id) => `466.p.${id}`);
    const logs = await readGameLogs(accessWith({ getGameLogs }), LEAGUE, keys);
    expect(getGameLogs.mock.calls.map(([, asked]) => asked.length)).toEqual([50, 10]);
    expect(gamesOnDate(logs, "2026-11-09").byPlayer.get("466.p.59")).toEqual(game("2026-11-09"));
    expect(gamesOnDate(logs, "2026-11-10").byPlayer.get("466.p.59")).toBeNull();
    expect(gamesOnDate(logs, "2026-11-10").byPlayer.has("466.p.60")).toBe(false);
    expect(getGameLogs).toHaveBeenCalledTimes(2);
  });
});
