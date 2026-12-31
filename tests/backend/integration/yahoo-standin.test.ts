import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { YahooFantasyDataSource } from "../../../server/fantasy/fantasy-data-source";
import { YahooLeagueResources } from "../../../server/fantasy/league-resources";
import { createYahooStandIn } from "../../../server/dev/yahoo-standin";
import { YahooApiClient } from "../../../server/fantasy/yahoo/yahoo-api-client";
import {
  YahooRateLimitedError,
  YahooUnavailableError,
} from "../../../server/fantasy/yahoo/yahoo-request-policy";
import { refreshAccessToken } from "../../../server/fantasy/yahoo/yahoo-auth";
import type { YahooTokenStorage } from "../../../server/storage/yahoo-token-storage";
import { YahooDailyStatsSource } from "../../../server/fantasy/yahoo-daily-stats-source";
import { DailyStatsRequests } from "../../../server/fantasy/yahoo/daily-stats-requests";
import { silentLogger } from "../../support/dependencies";

const LEAGUE = "466.l.100000";
let server: Server;
let origin: string;

beforeAll(async () => {
  server = createYahooStandIn({ fixturesDir: "tests/backend/fixtures/yahoo" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(async () => {
  await fetch(`${origin}/__scenario`, { method: "POST", body: JSON.stringify({ scenario: "ok" }) });
});

function scenario(name: string, times?: number) {
  return fetch(`${origin}/__scenario`, {
    method: "POST",
    body: JSON.stringify({ scenario: name, times }),
  });
}

/** A real Yahoo client, token manager and transport talking to the stand-in. */
async function client() {
  let stored = {
    userId: "u1",
    accessToken: "old-access",
    refreshToken: "old-refresh",
    expiresAt: 4_000_000_000,
    version: 1,
  };
  const storage: YahooTokenStorage = {
    getYahooToken: async () => stored,
    saveYahooToken: async (token) => {
      stored = { ...stored, ...token, version: stored.version + 1 };
      return stored;
    },
    deleteYahooToken: async () => undefined,
  };
  const sleeps: number[] = [];
  const created = await YahooApiClient.create(
    "u1",
    storage,
    {
      clientId: "id",
      clientSecret: "secret",
      providerRedirectUri: "http://127.0.0.1/callback",
      apiBaseUrl: `${origin}/fantasy/v2`,
      oauthBaseUrl: origin,
    },
    {
      now: () => Date.now(),
      sleep: async (ms) => void sleeps.push(ms),
    },
    () => undefined,
    {
      refresher: (token, id, secret, uri) =>
        refreshAccessToken(token, id, secret, uri, fetch, origin),
    }
  );
  return { client: created, sleeps, current: () => stored };
}

describe("the Yahoo stand-in, through the real transport", () => {
  it("replays the recorded league tables", async () => {
    const { client: yahoo } = await client();
    const source = new YahooFantasyDataSource(new YahooLeagueResources(async () => yahoo), {
      now: () => Date.parse("2025-12-11T18:00:00Z"),
    });

    const season = await source.getSeason(LEAGUE);
    const current = await source.getWeek(LEAGUE, "current");
    const week3 = await source.getWeek(LEAGUE, 3);

    expect(season.teams).toHaveLength(14);
    expect(current.scope).toEqual({ kind: "week", week: 8 });
    // The review environment shows games left from the recorded week table (D1).
    expect(current.teams.every((team) => team.games !== null)).toBe(true);
    expect(season.teams.every((team) => team.games === null)).toBe(true);
    expect(week3.scope).toEqual({ kind: "week", week: 3 });
    expect(week3.pairings).toHaveLength(7);
  });

  it("answers 429 and the client waits for Retry-After before succeeding", async () => {
    await scenario("rate-limit", 1);
    const { client: yahoo, sleeps } = await client();

    await expect(yahoo.get(`/league/${LEAGUE};out=settings,standings`)).resolves.toBeTruthy();
    expect(sleeps).toEqual([1000]);
  });

  it("fails with a rate-limit error when Yahoo keeps limiting", async () => {
    await scenario("rate-limit");
    const { client: yahoo } = await client();

    await expect(yahoo.get(`/league/${LEAGUE};out=settings,standings`)).rejects.toBeInstanceOf(
      YahooRateLimitedError
    );
  });

  it("retries a 5xx and then reports Yahoo unavailable", async () => {
    await scenario("unavailable", 1);
    const first = await client();
    await expect(
      first.client.get(`/league/${LEAGUE};out=settings,standings`)
    ).resolves.toBeTruthy();

    await scenario("unavailable");
    const second = await client();
    await expect(
      second.client.get(`/league/${LEAGUE};out=settings,standings`)
    ).rejects.toBeInstanceOf(YahooUnavailableError);
  });

  it("answers 401 for an expired token and the client refreshes and stores the new one", async () => {
    await scenario("unauthorized");
    const { client: yahoo, current } = await client();

    await expect(yahoo.get(`/league/${LEAGUE};out=settings,standings`)).resolves.toBeTruthy();

    expect(current().accessToken).toMatch(/^standin-access-/);
    expect(current().version).toBe(2);
  });

  it("keeps accepting a refreshed token after another request refreshes again", async () => {
    await scenario("unauthorized");
    const first = await client();
    const second = await client();
    const table = `/league/${LEAGUE};out=settings,standings`;
    await first.client.get(table);
    await second.client.get(table);
    const { accessToken } = first.current();
    expect(second.current().accessToken).not.toBe(accessToken);

    const { status } = await fetch(`${origin}/fantasy/v2${table}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(status).toBe(200);
  });

  it("does not answer at all in the timeout scenario", async () => {
    await scenario("timeout");
    const controller = new AbortController();
    const pending = fetch(`${origin}/fantasy/v2/league/${LEAGUE};out=settings,standings`, {
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 150);

    await expect(pending).rejects.toThrow();
  });

  it("serves the same league as 12 teams and 10 categories when asked, until the next scenario", async () => {
    const { client: yahoo } = await client();
    const source = new YahooFantasyDataSource(new YahooLeagueResources(async () => yahoo), {
      now: () => Date.parse("2025-12-11T18:00:00Z"),
    });
    await fetch(`${origin}/__scenario`, {
      method: "POST",
      body: JSON.stringify({ scenario: "ok", league: "12x10" }),
    });

    const season = await source.getSeason(LEAGUE);
    const current = await source.getWeek(LEAGUE, "current");
    const week3 = await source.getWeek(LEAGUE, 3);

    expect(season.settings.name).toBe("Test League");
    expect(season.teams).toHaveLength(12);
    expect(season.teams.every((team) => team.teamKey.startsWith(`${LEAGUE}.t.`))).toBe(true);
    for (const table of [current, week3]) {
      expect(table.settings.categories.map((category) => category.displayName)).toEqual([
        "FG%",
        "FT%",
        "3PT%",
        "PTS",
        "REB",
        "AST",
        "ST",
        "BLK",
        "TO",
        "PF",
      ]);
      expect(table.teams).toHaveLength(12);
      expect(table.pairings).toHaveLength(6);
      expect(new Set(table.pairings.flatMap((pairing) => pairing.teamKeys)).size).toBe(12);
      const values = table.teams.flatMap((team) => Object.values(team.categoryValues));
      expect(values.every((value) => typeof value === "number")).toBe(true);
    }

    await scenario("ok");
    expect((await source.getWeek(LEAGUE, "current")).teams).toHaveLength(14);
  });

  it("rejects an unknown scenario or league and a path it has no recording for", async () => {
    const bad = await scenario("meltdown");
    const badLeague = await fetch(`${origin}/__scenario`, {
      method: "POST",
      body: JSON.stringify({ scenario: "ok", league: "roto" }),
    });
    const missing = await fetch(`${origin}/fantasy/v2/player/466.p.1/stats`);

    expect(bad.status).toBe(400);
    expect(badLeague.status).toBe(400);
    expect(missing.status).toBe(404);
  });
});

describe("the Yahoo stand-in's daily stats, for the load test's call counts", () => {
  async function dailyStats() {
    const { client: yahoo } = await client();
    const requests = new DailyStatsRequests(async () => yahoo, silentLogger, { now: () => 0 });
    return new YahooDailyStatsSource(requests);
  }

  async function calls(): Promise<number> {
    const state = (await (await fetch(`${origin}/__state`)).json()) as { requests: string[] };
    return state.requests.length;
  }

  it("serves a cold Matchup Today for any two teams through the real Yahoo source in 6 calls after the table", async () => {
    const before = await calls();
    const source = await dailyStats();

    const mine = await source.getTeamDay(LEAGUE, `${LEAGUE}.t.11`, "2025-12-14");
    const theirs = await source.getTeamDay(LEAGUE, `${LEAGUE}.t.3`, "2025-12-14");
    const players = [...mine.players, ...theirs.players].map(({ player }) => player.playerKey);
    const logs = await source.getGameLogs(LEAGUE, players);
    const season = await source.getPlayerStats(LEAGUE, "season", players);

    expect(mine.teamKey).toBe(`${LEAGUE}.t.11`);
    expect(new Set(players).size).toBe(30);
    expect(logs.players.map((player) => player.playerKey)).toEqual(players);
    expect(season.players.map((player) => player.playerKey)).toEqual(players);
    expect((await calls()) - before).toBe(6);
  });

  it("serves listed players' rostered % in 1 call", async () => {
    const source = await dailyStats();
    const keys = [`${LEAGUE.split(".")[0]}.p.1`, `${LEAGUE.split(".")[0]}.p.2`];
    const { players } = await source.getRosteredPercents(LEAGUE, keys);
    expect(players).toEqual(keys.map((playerKey) => ({ playerKey, percent: 42 })));
  });

  it("serves Players pages in 1 call each and the league schedule for all 30 teams in 3", async () => {
    const source = await dailyStats();
    const before = await calls();

    const first = await source.listPlayers(LEAGUE, {
      status: "available",
      sort: "actualRank",
      start: 0,
    });
    const centres = await source.listPlayers(LEAGUE, {
      status: "available",
      position: "C",
      search: "Doncic",
      sort: "actualRank",
      start: 25,
    });
    expect((await calls()) - before).toBe(2);
    const schedule = await source.getSchedule(LEAGUE);

    expect(first.players).toHaveLength(25);
    expect(first.players[0].player.playerKey.startsWith("466.p.")).toBe(true);
    expect(centres.players).toHaveLength(25);
    expect(schedule.teams).toHaveLength(30);
    expect((await calls()) - before).toBe(5);
  });

  it("serves the weeks, a team's moves and the draft in this league's game", async () => {
    const source = await dailyStats();

    await expect(source.getWeeks(LEAGUE)).resolves.toHaveProperty("weeks");
    await expect(source.getTransactions(LEAGUE, `${LEAGUE}.t.3`)).resolves.toHaveProperty(
      "transactions"
    );
    await expect(source.getDraft(LEAGUE)).resolves.toHaveProperty("picks");
  });
});
