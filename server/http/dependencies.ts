import type { Request, Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "../config/config";
import type { Logger } from "../utils/logger";
import type { YahooClientCreator } from "./request-context";
import type { OwnerScopedStorage } from "../storage/yahoo-token-storage";
import type { Clock } from "../utils/clock";
import type { FantasyDataSource } from "../fantasy/fantasy-data-source";
import type { YahooClientProvider } from "./request-context";
import type { DailyStatsSource } from "../fantasy/daily-stats-source";
import type { ProjectionSource } from "../fantasy/projection-source";
import type { Features } from "../../shared/api/account";
import type { BasketballMonsterSource } from "../fantasy/basketball-monster/basketball-monster-source";
import type { AgentGrants } from "./auth/supabase-agent-grants";
import type { AdminAccess } from "../storage/supabase-admin-access";
import type { TriggerSecretCheck } from "./auth/trigger-secret";
import type { ProjectionCollector } from "../services/projection-collector";
import type { AgentProjectionCheck } from "../services/agent-projection-check";
import type { SupabaseProjectionHistory } from "../storage/projection-history";

/**
 * Everything the composition root builds and hands to routes, middleware and
 * controllers. Nothing below the composition root reads configuration or
 * constructs these collaborators itself.
 */
export interface ServerDependencies {
  readonly config: AppConfig;
  readonly logger: Logger;
  readonly clock: Clock;
  /** A Supabase client acting as the request's user. */
  createSupabaseClient(req: Request, res: Response): SupabaseClient;
  /** A Supabase client acting as an agent token's user, from the token alone. */
  createAgentSupabaseClient(accessToken: string): SupabaseClient;
  /** The owner's projection history, read as an agent token's user through `client`. */
  createProjectionHistory(client: SupabaseClient): SupabaseProjectionHistory;
  /** The agent grants of the user a browser client is signed in as. */
  createAgentGrants(client: SupabaseClient): AgentGrants;
  /** The admin database functions, called as the user a browser client is signed in as. */
  createAdminAccess(client: SupabaseClient): AdminAccess;
  /** Owner-scoped storage for one signed-in user. */
  createOwnerStorage(client: SupabaseClient, ownerId: string): OwnerScopedStorage;
  /** A Yahoo API client for one user, reading tokens from their storage; `onRequest` runs for each HTTP attempt. */
  createYahooClient: YahooClientCreator;
  /** A fantasy data source that reads through the request's one Yahoo client. */
  createFantasyDataSource(yahooClient: YahooClientProvider): FantasyDataSource;
  /**
   * The daily-stats source for one request, reading through the request's Yahoo
   * client and logging on its logger; null where none is wired, so the endpoints answer NOT_FOUND.
   */
  readonly createDailyStatsSource:
    ((request: { yahooClient: YahooClientProvider; logger: Logger }) => DailyStatsSource) | null;
  /** Where projections come from; null until FAN-94 picks a source. */
  readonly projectionSource: ProjectionSource | null;
  /** The owner's Basketball Monster projections for their agents; null when not configured. */
  readonly basketballMonster: {
    readonly ownerUserId: string;
    readonly source: BasketballMonsterSource;
  } | null;
  /** Which screens the server has wired, reported by `GET /api/me`. */
  readonly features: Features;
  /** The timed projections check (FAN-191); null unless the owner's link and the recorder are configured. */
  readonly projectionCollector: Pick<ProjectionCollector, "check"> | null;
  /** The check the owner's agent starts with `check_basketball_monster_projections` (FAN-192); null when the collector is. */
  readonly agentProjectionCheck: Pick<AgentProjectionCheck, "run"> | null;
  /** Checks that a request carries the Supabase timer's secret. */
  readonly checkTriggerSecret: TriggerSecretCheck;
  /** Revokes a Yahoo refresh token at Yahoo; true when Yahoo confirmed it, and never throws. */
  revokeYahooGrant(refreshToken: string): Promise<boolean>;
}
