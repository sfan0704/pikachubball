import type { Preferences } from "../../shared/api/account";
import { featureSchema } from "../../shared/api/admin";
import {
  leagueStatusSchema,
  type UserLeague,
  type UserLeagueInput,
} from "../../shared/api/leagues";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { AppError, ForbiddenError, UnauthorizedError } from "../../shared/api/errors";
import type {
  OwnerScopedStorage,
  RequestAccess,
  StoredYahooToken,
  YahooConnectionInput,
  YahooTokenInput,
} from "./yahoo-token-storage";
import type { OwnerTokenCipher } from "./owner-token-cipher";

interface ConnectionRow {
  owner_id: string;
  access_token_ciphertext: string;
  refresh_token_ciphertext: string;
  token_expires_at: number | string;
  token_version: number;
}

const requestAccessSchema = z.discriminatedUnion("active", [
  z.object({ active: z.literal(false) }),
  z.object({
    active: z.literal(true),
    yahoo_guid: z.string().min(1).nullable(),
    display_name: z.string().nullable(),
    owns_league: z.boolean().nullable(),
    connection: z
      .object({
        access_token_ciphertext: z.string(),
        refresh_token_ciphertext: z.string(),
        token_expires_at: z.number(),
        token_version: z.number().int().positive(),
      })
      .nullable(),
    features: z.array(featureSchema),
  }),
]);

/** What `openRequest` read ahead; each part is used at most as described where it is read. */
interface ReadAhead {
  league?: { leagueKey: string; owned: boolean };
  /** Present until first read or any token write; null when Yahoo is not connected. */
  connection?: ConnectionRow | null;
}

function storageFailure(operation: string, error: unknown): Error {
  const code =
    typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
  return new Error(`Supabase ${operation} failed (${code})`, { cause: error });
}

/** Database codes that mean the database itself is unreachable or still starting. */
const TRANSIENT_DB_CODES = new Set([
  "",
  "XX000",
  "08001",
  "08006",
  "57P03",
  "57014",
  "53300",
  "PGRST000",
  "PGRST001",
  "PGRST002",
  "PGRST003",
]);

/**
 * Classifies a failed request-access read (FAN-257): only a known auth code
 * earns 401, transient infrastructure is 503, and everything else (missing
 * function/table, permission, deployment skew) is 500 by default.
 */
function accessFailure(error: unknown): Error {
  const code =
    typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (code === "PGRST301" || code === "PGRST303") {
    return new UnauthorizedError("Authentication required", { cause: error });
  }
  if (TRANSIENT_DB_CODES.has(code)) {
    return new AppError("AUTH_UNAVAILABLE", "Sign-in isn't responding right now", undefined, {
      cause: error,
    });
  }
  return new AppError(
    "INTERNAL_ERROR",
    `Supabase request access read failed (${code || "unknown"})`,
    undefined,
    { cause: error }
  );
}

export class SupabaseOwnerStorage implements OwnerScopedStorage {
  private readAhead: ReadAhead = {};

  constructor(
    private readonly client: SupabaseClient,
    private readonly ownerId: string,
    private readonly cipher: OwnerTokenCipher
  ) {}

  private assertOwner(userId: string): void {
    if (userId !== this.ownerId) {
      throw new Error("Owner-scoped repository rejected a foreign user id");
    }
  }

  private decryptRow(row: ConnectionRow): StoredYahooToken {
    this.assertOwner(row.owner_id);
    return {
      userId: row.owner_id,
      accessToken: this.cipher.decrypt(row.owner_id, "access", row.access_token_ciphertext),
      refreshToken: this.cipher.decrypt(row.owner_id, "refresh", row.refresh_token_ciphertext),
      expiresAt: Number(row.token_expires_at),
      version: row.token_version,
    };
  }

  /**
   * The one read every request makes: `load_request_access` answers for the
   * signed caller only, browser or agent, which is why the later reads below
   * go through it too: agent tokens can read no table directly (FAN-173).
   * Null once the session has ended, such as when the user deleted their data.
   */
  private async loadAccess(leagueKey: string | null) {
    let data: unknown;
    try {
      const result = await this.client.rpc("load_request_access", {
        p_league_key: leagueKey,
      });
      if (result.error) {
        throw accessFailure(result.error);
      }
      data = result.data;
    } catch (error) {
      // A transport throw never produced a PostgREST code; the database is
      // unreachable, which is transient, not a dead session.
      throw error instanceof AppError
        ? error
        : new AppError("AUTH_UNAVAILABLE", "Sign-in isn't responding right now", undefined, {
            cause: error,
          });
    }
    let access;
    try {
      access = requestAccessSchema.parse(data);
    } catch (error) {
      // Shape mismatch (unknown enum, blank guid) is deployment skew between
      // database and code, not a session problem.
      throw new AppError(
        "INTERNAL_ERROR",
        "Supabase request access has an unexpected shape",
        undefined,
        {
          cause: error,
        }
      );
    }
    return access.active ? access : null;
  }

  async openRequest(leagueKey: string | null): Promise<RequestAccess> {
    const access = await this.loadAccess(leagueKey);
    if (access === null) {
      throw new UnauthorizedError("Supabase session is no longer active");
    }
    if (access.yahoo_guid === null) {
      throw new ForbiddenError("Authenticated session is not a Yahoo identity");
    }
    this.readAhead = {
      league:
        leagueKey !== null && access.owns_league !== null
          ? { leagueKey, owned: access.owns_league }
          : undefined,
      connection: access.connection && { owner_id: this.ownerId, ...access.connection },
    };
    return {
      yahooGuid: access.yahoo_guid,
      displayName: access.display_name,
      features: access.features,
    };
  }

  /** The tokens `openRequest` read, once; later reads go to the database so a refresh race sees the latest. */
  private takeReadAheadConnection(): ConnectionRow | null | undefined {
    const { connection } = this.readAhead;
    delete this.readAhead.connection;
    return connection;
  }

  async saveYahooConnection(connection: YahooConnectionInput): Promise<StoredYahooToken> {
    this.assertOwner(connection.userId);
    delete this.readAhead.connection;
    const accessCiphertext = this.cipher.encrypt(this.ownerId, "access", connection.accessToken);
    const refreshCiphertext = this.cipher.encrypt(this.ownerId, "refresh", connection.refreshToken);
    const { data, error } = await this.client.rpc("upsert_yahoo_connection", {
      p_yahoo_guid: connection.yahooGuid,
      p_display_name: connection.displayName,
      p_email: connection.email,
      p_access_token_ciphertext: accessCiphertext,
      p_refresh_token_ciphertext: refreshCiphertext,
      p_token_expires_at: connection.expiresAt,
      p_encryption_key_version: this.cipher.keyVersion,
    });
    if (error || typeof data !== "number") {
      throw storageFailure("connection upsert", error);
    }
    return { ...connection, version: data };
  }

  async saveYahooToken(
    token: YahooTokenInput,
    options: { expectedVersion?: number } = {}
  ): Promise<StoredYahooToken> {
    this.assertOwner(token.userId);
    const expectedVersion = options.expectedVersion;
    if (typeof expectedVersion !== "number" || !Number.isInteger(expectedVersion)) {
      throw new Error("Token rotation requires the version that was read");
    }
    delete this.readAhead.connection;
    const { data, error } = await this.client.rpc("rotate_yahoo_tokens", {
      p_expected_version: expectedVersion,
      p_access_token_ciphertext: this.cipher.encrypt(this.ownerId, "access", token.accessToken),
      p_refresh_token_ciphertext: this.cipher.encrypt(this.ownerId, "refresh", token.refreshToken),
      p_token_expires_at: token.expiresAt,
      p_encryption_key_version: this.cipher.keyVersion,
    });
    if (error) {
      throw storageFailure("token rotation", error);
    }
    if (data !== true) {
      throw new Error("Yahoo token changed during refresh; stale result rejected");
    }
    return { ...token, version: expectedVersion + 1 };
  }

  async getYahooToken(userId: string): Promise<StoredYahooToken | undefined> {
    this.assertOwner(userId);
    const readAhead = this.takeReadAheadConnection();
    if (readAhead !== undefined) {
      return readAhead ? this.decryptRow(readAhead) : undefined;
    }
    const connection = (await this.loadAccess(null))?.connection;
    return connection ? this.decryptRow({ owner_id: this.ownerId, ...connection }) : undefined;
  }

  async deleteYahooToken(userId: string): Promise<void> {
    this.assertOwner(userId);
    delete this.readAhead.connection;
    const { error } = await this.client
      .from("yahoo_connections")
      .delete()
      .eq("owner_id", this.ownerId);
    if (error) {
      throw storageFailure("connection delete", error);
    }
  }

  async getPreferences(): Promise<Preferences> {
    const { data, error } = await this.client
      .from("user_preferences")
      .select("selected_league_key,selected_team_key,display")
      .eq("owner_id", this.ownerId)
      .maybeSingle();
    if (error) {
      throw storageFailure("preferences read", error);
    }
    return {
      selectedLeagueKey: data?.selected_league_key ?? null,
      selectedTeamKey: data?.selected_team_key ?? null,
      display: data?.display ?? {},
    };
  }

  async savePreferences(preferences: Preferences): Promise<void> {
    const { error } = await this.client.from("user_preferences").upsert(
      {
        owner_id: this.ownerId,
        selected_league_key: preferences.selectedLeagueKey,
        selected_team_key: preferences.selectedTeamKey,
        display: preferences.display,
      },
      { onConflict: "owner_id" }
    );
    if (error) {
      throw storageFailure("preferences save", error);
    }
  }

  async getPunts(leagueKey: string, teamKey: string): Promise<readonly string[] | null> {
    // A function, not the table: agents read through here too, and their tokens can read no table.
    const { data, error } = await this.client.rpc("read_saved_punts", {
      p_league_key: leagueKey,
      p_team_key: teamKey,
    });
    if (error) {
      throw storageFailure("punts read", error);
    }
    return z.array(z.string()).nullable().parse(data);
  }

  async savePunts(leagueKey: string, teamKey: string, statIds: readonly string[]): Promise<void> {
    const { error } = await this.client.from("user_punts").upsert(
      {
        owner_id: this.ownerId,
        league_key: leagueKey,
        team_key: teamKey,
        stat_ids: statIds,
      },
      { onConflict: "owner_id,league_key,team_key" }
    );
    if (error) {
      throw storageFailure("punts save", error);
    }
  }

  async listUserLeagues(): Promise<UserLeague[]> {
    const { data, error } = await this.client
      .from("user_leagues")
      .select("league_key,team_key,name,season,status,synced_at")
      .eq("owner_id", this.ownerId)
      .order("season", { ascending: false, nullsFirst: false })
      .order("name");
    if (error) {
      throw storageFailure("league list", error);
    }
    return (data ?? []).map((row) => ({
      leagueKey: row.league_key,
      teamKey: row.team_key,
      name: row.name,
      season: row.season,
      status: leagueStatusSchema.parse(row.status),
      syncedAt: row.synced_at,
    }));
  }

  async replaceUserLeagues(leagues: readonly UserLeagueInput[]): Promise<void> {
    delete this.readAhead.league;
    const { error } = await this.client.rpc("replace_user_leagues", {
      p_leagues: leagues.map((league) => ({
        league_key: league.leagueKey,
        team_key: league.teamKey,
        season: league.season,
        name: league.name,
        status: league.status,
      })),
    });
    if (error) {
      throw storageFailure("league replacement", error);
    }
  }

  async deleteAccount(): Promise<void> {
    this.readAhead = {};
    const { error } = await this.client.rpc("delete_my_account");
    if (error) {
      throw storageFailure("account deletion", error);
    }
  }

  /**
   * Answered from the last check of the same league in this request, so an
   * agent tool that reads many weeks of one league checks it once.
   */
  async ownsLeague(leagueKey: string): Promise<boolean> {
    if (this.readAhead.league?.leagueKey === leagueKey) {
      return this.readAhead.league.owned;
    }
    const owned = (await this.loadAccess(leagueKey))?.owns_league === true;
    this.readAhead.league = { leagueKey, owned };
    return owned;
  }
}

/** Owner-scoped storage for one signed-in user, using the cipher the composition root built. */
export function createSupabaseOwnerStorage(
  client: SupabaseClient,
  ownerId: string,
  cipher: OwnerTokenCipher
): SupabaseOwnerStorage {
  return new SupabaseOwnerStorage(client, ownerId, cipher);
}
