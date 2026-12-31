// An app whose agent tools read the Yahoo stand-in through the real Yahoo
// client, league source and daily-stats source, signed in as an agent of
// user-1 who has the recorded league 466.l.100000 (team 11).
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import request from "supertest";
import { vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createApp } from "../../server/http/app";
import { createAppErrorHandler } from "../../server/http/composition-root";
import { createYahooStandIn } from "../../server/dev/yahoo-standin";
import { YahooApiClient } from "../../server/fantasy/yahoo/yahoo-api-client";
import { refreshAccessToken } from "../../server/fantasy/yahoo/yahoo-auth";
import {
  YahooFantasyDataSource,
  type FantasyDataSource,
} from "../../server/fantasy/fantasy-data-source";
import type { TeamTable } from "../../shared/domain";
import { YahooLeagueResources } from "../../server/fantasy/league-resources";
import { HttpBasketballMonsterSource } from "../../server/fantasy/basketball-monster/http-basketball-monster-source";
import { YahooDailyStatsSource } from "../../server/fantasy/yahoo-daily-stats-source";
import { FixtureDailyStatsSource } from "../../server/fantasy/fixture/fixture-daily-stats-source";
import { DailyStatsRequests } from "../../server/fantasy/yahoo/daily-stats-requests";
import type {
  OwnerScopedStorage,
  StoredYahooToken,
} from "../../server/storage/yahoo-token-storage";
import type { Logger } from "../../server/utils/logger";
import type { ServerDependencies } from "../../server/http/dependencies";
import { fixedClock } from "./clock";
import {
  buildTestConfig,
  buildTestDependencies,
  openedRequest,
  signedInSupabaseClient,
  silentLogger,
} from "./dependencies";

/** The recorded league the agent's user has. */
export const AGENT_LEAGUE = "466.l.100000";
/** The user's team in it, as the stand-in's user teams say. */
export const AGENT_TEAM = `${AGENT_LEAGUE}.t.11`;
export const AGENT_CLIENT_ID = "9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d";
/** A Wednesday in the recorded weeks (week of 2026-11-09), 3 PM US Eastern. */
export const AGENT_TEST_TIME = "2026-11-11T20:00:00.000Z";

/** A running stand-in and its origin. */
export interface StandIn {
  readonly server: Server;
  readonly origin: string;
  scenario(name: string, times?: number): Promise<void>;
  /** The Fantasy API paths asked since the last scenario change. */
  requests(): Promise<string[]>;
}

/** Starts the stand-in on a free loopback port. */
export async function startStandIn(): Promise<StandIn> {
  const server = createYahooStandIn({ fixturesDir: "tests/backend/fixtures/yahoo" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    server,
    origin,
    scenario: async (name, times) => {
      await fetch(`${origin}/__scenario`, {
        method: "POST",
        body: JSON.stringify({ scenario: name, times }),
      });
    },
    requests: async () =>
      ((await (await fetch(`${origin}/__state`)).json()) as { requests: string[] }).requests,
  };
}

/** Storage for the agent's user: the league check answers from `leagues`, and Yahoo tokens live in memory. */
function agentStorage(
  leagues: ReadonlySet<string>,
  refreshToken: string,
  savedPunts: readonly string[] | null
) {
  let stored: StoredYahooToken = {
    userId: "user-1",
    accessToken: "local-access-a",
    refreshToken,
    expiresAt: Date.parse("2030-01-01T00:00:00Z"),
    version: 1,
  };
  return {
    openRequest: vi.fn(openedRequest),
    ownsLeague: vi.fn(async (leagueKey: string) => leagues.has(leagueKey)),
    getPunts: vi.fn(async (): Promise<readonly string[] | null> => savedPunts),
    getYahooToken: async () => stored,
    saveYahooToken: async (token: Omit<StoredYahooToken, "version">) => {
      stored = { ...stored, ...token, version: (stored.version ?? 0) + 1 };
      return stored;
    },
    deleteYahooToken: async () => undefined,
  };
}

/** One database function call the agent's Supabase client made. */
export interface RpcCall {
  readonly name: string;
  readonly args: unknown;
}

/** The agent token's Supabase client: user-1's claims, and the projection history read functions answering `rows`. */
function agentClientWith(
  rows: Readonly<Record<string, unknown[]>>,
  calls: RpcCall[]
): SupabaseClient {
  return {
    auth: {
      getClaims: async () => ({
        data: { claims: { sub: "user-1", client_id: AGENT_CLIENT_ID } },
        error: null,
      }),
    },
    rpc: async (name: string, args: unknown) => {
      calls.push({ name, args });
      return { data: rows[name] ?? [], error: null };
    },
  } as unknown as SupabaseClient;
}

/** Options for one test app. */
export interface AgentAppOptions {
  /** Reads daily stats from the made-up fixture league instead of the recordings, whose few games rank nobody. */
  readonly fixtureDailyStats?: boolean;
  readonly leagues?: readonly string[];
  /** The stored Yahoo refresh token; "revoked" makes the stand-in refuse a refresh. */
  readonly refreshToken?: string;
  /** The stat ids the user saved as punts; null, the default, when they never chose. */
  readonly savedPunts?: readonly string[];
  readonly logger?: Logger;
  /** Rewrites every league and team name Yahoo returns, as a league mate could name them. */
  readonly names?: (name: string) => string;
  /** Turns on the Basketball Monster tools for `ownerUserId` (user-1 by default), reading the file through `fetch`. */
  readonly projections?: { readonly fetch: typeof fetch; readonly ownerUserId?: string };
  /** The check behind `check_basketball_monster_projections`; the tool is listed only with it and `projections`. */
  readonly projectionCheck?: ServerDependencies["agentProjectionCheck"];
  /** What the projection history's database functions answer, by function name; empty when left out. */
  readonly historyRows?: Readonly<Record<string, unknown[]>>;
  /** The owner's saved projection history, as the agent token's client reads it. */
  readonly projectionHistory?: ServerDependencies["createProjectionHistory"];
}

/** The test projections link; the key is made up. */
export const PROJECTIONS_LINK = new URL(
  "https://basketballmonster.com/dailyprojections.aspx?exportcsv=made-up-test-key"
);

function projectionsWiring(options: AgentAppOptions, clock: ReturnType<typeof fixedClock>) {
  const projections = options.projections;
  if (projections === undefined) {
    return null;
  }
  return {
    ownerUserId: projections.ownerUserId ?? "user-1",
    source: new HttpBasketballMonsterSource({
      link: PROJECTIONS_LINK,
      fetch: projections.fetch,
      logger: options.logger ?? silentLogger,
      clock,
    }),
  };
}

/** A league source whose league and team names pass through `names`. */
function renamed(source: FantasyDataSource, names: (name: string) => string): FantasyDataSource {
  const table = (data: TeamTable): TeamTable => ({
    ...data,
    teams: data.teams.map((team) => ({ ...team, teamName: names(team.teamName) })),
  });
  return {
    listLeagues: async () =>
      (await source.listLeagues()).map((league) => ({ ...league, name: names(league.name) })),
    getSeason: async (leagueKey) => table(await source.getSeason(leagueKey)),
    getWeek: async (leagueKey, week) => table(await source.getWeek(leagueKey, week)),
    getLeagueRules: async (leagueKey) => {
      const rules = await source.getLeagueRules(leagueKey);
      return {
        ...rules,
        teams: rules.teams.map((team) => ({ ...team, teamName: names(team.teamName) })),
      };
    },
  };
}

/** The app with agent tools over the stand-in, and the storage double behind it. */
export function buildAgentApp(standIn: StandIn, options: AgentAppOptions = {}) {
  const clock = fixedClock(AGENT_TEST_TIME);
  const storage = agentStorage(
    new Set(options.leagues ?? [AGENT_LEAGUE]),
    options.refreshToken ?? "r1",
    options.savedPunts ?? null
  );
  const rpcCalls: RpcCall[] = [];
  const agentClient = agentClientWith(options.historyRows ?? {}, rpcCalls);
  const config = buildTestConfig({
    yahoo: {
      clientId: "id",
      clientSecret: "secret",
      providerRedirectUri: "http://127.0.0.1/callback",
      apiBaseUrl: `${standIn.origin}/fantasy/v2`,
      oauthBaseUrl: standIn.origin,
    },
  });
  const dependencies = buildTestDependencies({
    config,
    clock,
    logger: options.logger ?? silentLogger,
    createAgentSupabaseClient: () => agentClient,
    // The same user in a browser, so a test can compare a screen's endpoint with a tool.
    createSupabaseClient: () => signedInSupabaseClient,
    createOwnerStorage: () => storage as unknown as OwnerScopedStorage,
    createYahooClient: (userId, owner, onRequest) =>
      YahooApiClient.create(
        userId,
        owner,
        config.yahoo,
        { now: () => clock.now(), sleep: async () => undefined },
        onRequest,
        {
          refresher: (token, id, secret, uri) =>
            refreshAccessToken(token, id, secret, uri, fetch, standIn.origin),
        }
      ),
    createFantasyDataSource: (yahooClient) => {
      const source = new YahooFantasyDataSource(new YahooLeagueResources(yahooClient), clock);
      return options.names ? renamed(source, options.names) : source;
    },
    createDailyStatsSource: ({ yahooClient, logger }) =>
      options.fixtureDailyStats
        ? new FixtureDailyStatsSource(clock)
        : new YahooDailyStatsSource(new DailyStatsRequests(yahooClient, logger, clock)),
    basketballMonster: projectionsWiring(options, clock),
    agentProjectionCheck: options.projectionCheck ?? null,
    ...(options.projectionHistory ? { createProjectionHistory: options.projectionHistory } : {}),
  });
  const app = createApp(dependencies);
  app.use(createAppErrorHandler(dependencies));
  return { app, storage, clock, rpcCalls };
}

/** What a tool call answered: its parsed body, and whether it is an error. */
export interface ToolAnswer {
  readonly isError: boolean;
  readonly body: Record<string, unknown>;
}

/** Calls one tool as the agent and parses its JSON result. */
export async function callTool(
  app: ReturnType<typeof buildAgentApp>["app"],
  name: string,
  args: Record<string, unknown> = {}
): Promise<ToolAnswer> {
  const response = await request(app)
    .post("/mcp")
    .set("Accept", "application/json, text/event-stream")
    .set("Authorization", "Bearer agent-token")
    .send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  if (response.status !== 200) {
    throw new Error(`tools/call answered ${response.status}`);
  }
  const result = response.body.result as { isError?: boolean; content: { text: string }[] };
  const text = result.content[0]?.text ?? "";
  return {
    isError: result.isError === true,
    body: (text.startsWith("{") ? JSON.parse(text) : { text }) as Record<string, unknown>,
  };
}
