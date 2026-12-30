import type { Request, Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseBearerClient, createSupabaseRequestClient } from "./auth/supabase-auth";
import { createSupabaseAgentGrants } from "./auth/supabase-agent-grants";
import { createSupabaseAdminAccess } from "../storage/supabase-admin-access";
import type { AppConfig } from "../config/config";
import type { ServerDependencies } from "./dependencies";
import { createErrorHandler } from "./middleware/error-handler";
import { YahooApiClient } from "../fantasy/yahoo/yahoo-api-client";
import { systemClock as yahooTimers } from "../fantasy/yahoo/yahoo-request-policy";
import { YahooFantasyDataSource } from "../fantasy/fantasy-data-source";
import { YahooLeagueResources } from "../fantasy/league-resources";
import { refreshAccessToken, revokeYahooToken } from "../fantasy/yahoo/yahoo-auth";
import { AesGcmOwnerTokenCipher } from "../storage/owner-token-cipher";
import { createSupabaseOwnerStorage } from "../storage/supabase-owner-storage";
import { SupabaseProjectionHistory } from "../storage/projection-history";
import { frozenClock, systemClock, type Clock } from "../utils/clock";
import { createLogger } from "../utils/logger";
import { FixtureDailyStatsSource } from "../fantasy/fixture/fixture-daily-stats-source";
import { YahooDailyStatsSource } from "../fantasy/yahoo-daily-stats-source";
import { DailyStatsRequests } from "../fantasy/yahoo/daily-stats-requests";
import type { YahooClientProvider } from "./request-context";
import type { Logger } from "../utils/logger";
import type { ProjectionSource } from "../fantasy/projection-source";
import {
  HttpBasketballMonsterSource,
  readDailyFile,
} from "../fantasy/basketball-monster/http-basketball-monster-source";
import { ProjectionCollector } from "../services/projection-collector";
import { AgentProjectionCheck } from "../services/agent-projection-check";
import {
  connectAsRecorder,
  PostgresProjectionCheckRecorder,
} from "../storage/projection-check-recorder";
import { acceptTriggerSecret } from "./auth/trigger-secret";
import type { Features } from "../../shared/api/account";

/** What the Yahoo daily-stats source gets from each request. */
interface DailyStatsRequestScope {
  readonly yahooClient: YahooClientProvider;
  readonly logger: Logger;
}

/**
 * Which daily-stats screens production shows. Each turns on only once every
 * dataset it reads is connected to Yahoo: Matchup and League since FAN-116,
 * Players since FAN-119.
 */
const YAHOO_DAILY_STATS_SCREENS = { matchupAndLeague: true, players: true } as const;

/**
 * Daily stats run on the fixture source wherever the Yahoo stand-in is in use
 * (local, CI, review), with every screen on, except the load test, which reads
 * the stand-in through the Yahoo source to count calls. Everywhere else they
 * read Yahoo, and production shows only the screens whose datasets are connected.
 */
function dailyStatsWiring(config: AppConfig, clock: Clock) {
  const projectionSource: ProjectionSource | null = null;
  const projections = projectionSource !== null;
  if (config.localDailyStats === "fixture") {
    const fixture = new FixtureDailyStatsSource(clock);
    return {
      createDailyStatsSource: () => fixture,
      projectionSource,
      features: { matchupAndLeague: true, players: true, projections } satisfies Features,
    };
  }
  return {
    createDailyStatsSource: ({ yahooClient, logger }: DailyStatsRequestScope) =>
      new YahooDailyStatsSource(new DailyStatsRequests(yahooClient, logger, clock)),
    projectionSource,
    features: (config.localStack
      ? { matchupAndLeague: true, players: true, projections }
      : { ...YAHOO_DAILY_STATS_SCREENS, projections }) satisfies Features,
  };
}

/** The owner's projections source when Basketball Monster is configured. */
function basketballMonsterWiring(config: AppConfig, clock: Clock, logger: Logger) {
  const settings = config.basketballMonster;
  if (config.basketballMonsterProblem !== null) {
    logger.warn(
      `Basketball Monster tools are off: ${config.basketballMonsterProblem}. Set both BBM_OWNER_USER_ID and BBM_PROJECTIONS_URL to turn them on.`
    );
  }
  if (settings === null) {
    return null;
  }
  return {
    ownerUserId: settings.ownerUserId,
    source: new HttpBasketballMonsterSource({
      link: settings.projectionsLink,
      fetch,
      logger,
      clock,
    }),
  };
}

/**
 * The projections check, started by the timer or the owner's agent, when the
 * owner's link and the recorder connection are both set.
 */
function projectionCollectorWiring(config: AppConfig, clock: Clock, logger: Logger) {
  const settings = config.basketballMonster;
  const databaseUrl = config.projectionsRecorderDatabaseUrl;
  if (config.projectionsRecorderProblem !== null) {
    logger.warn(`Projections collector is off: ${config.projectionsRecorderProblem}.`);
  }
  if (settings === null || databaseUrl === null) {
    return { projectionCollector: null, agentProjectionCheck: null };
  }
  const recorder = new PostgresProjectionCheckRecorder(connectAsRecorder(databaseUrl));
  const collector = new ProjectionCollector({
    ownerId: settings.ownerUserId,
    readFile: () => readDailyFile({ link: settings.projectionsLink, fetch, logger, clock }),
    recorder,
    clock,
    logger,
  });
  return {
    projectionCollector: collector,
    agentProjectionCheck: new AgentProjectionCheck({
      ownerId: settings.ownerUserId,
      collector,
      claims: recorder,
    }),
  };
}

function projectionTriggerWiring(config: AppConfig, logger: Logger) {
  if (config.projectionsTriggerProblem !== null) {
    logger.warn(`Projections trigger secret is ignored: ${config.projectionsTriggerProblem}.`);
  }
  return acceptTriggerSecret(config.projectionsTriggerSecret);
}

/**
 * The one place that turns configuration into concrete collaborators.
 * Everything below receives what it needs through these dependencies.
 */
export function createServerDependencies(
  config: AppConfig,
  clock: Clock = config.localFixedTime === null ? systemClock : frozenClock(config.localFixedTime)
): ServerDependencies {
  const logger = createLogger({ debug: config.nodeEnv === "development" });
  const cipher = AesGcmOwnerTokenCipher.fromKeyring({
    currentKey: config.encryptionKey,
    currentVersion: config.encryptionKeyVersion,
    previousKey: config.encryptionKeyPrevious,
  });

  return {
    config,
    logger,
    clock,
    ...dailyStatsWiring(config, clock),
    basketballMonster: basketballMonsterWiring(config, clock, logger),
    ...projectionCollectorWiring(config, clock, logger),
    checkTriggerSecret: projectionTriggerWiring(config, logger),
    createSupabaseClient: (req: Request, res: Response): SupabaseClient =>
      createSupabaseRequestClient(req, res, config.auth),
    createAgentSupabaseClient: (accessToken) =>
      createSupabaseBearerClient(accessToken, config.auth),
    createProjectionHistory: (client) => new SupabaseProjectionHistory(client),
    createAgentGrants: createSupabaseAgentGrants,
    createAdminAccess: createSupabaseAdminAccess,
    createOwnerStorage: (client, ownerId) => createSupabaseOwnerStorage(client, ownerId, cipher),
    revokeYahooGrant: (refreshToken) =>
      revokeYahooToken(
        refreshToken,
        config.yahoo.clientId ?? "",
        config.yahoo.clientSecret ?? "",
        fetch,
        config.yahoo.oauthBaseUrl
      ),
    createFantasyDataSource: (yahooClient) =>
      new YahooFantasyDataSource(new YahooLeagueResources(yahooClient), clock),
    createYahooClient: (userId, storage, onRequest) =>
      YahooApiClient.create(
        userId,
        storage,
        config.yahoo,
        { now: () => clock.now(), sleep: yahooTimers.sleep },
        onRequest,
        {
          refresher: (refreshToken, clientId, clientSecret, redirectUri) =>
            refreshAccessToken(
              refreshToken,
              clientId,
              clientSecret,
              redirectUri,
              fetch,
              config.yahoo.oauthBaseUrl
            ),
        }
      ),
  };
}

/** The error handler for an app built from these dependencies; register it after every route. */
export function createAppErrorHandler({ config, logger }: ServerDependencies) {
  return createErrorHandler({ logger, exposeErrorDetails: config.nodeEnv === "development" });
}
