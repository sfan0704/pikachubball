import type { Preferences } from "../../shared/api/account";
import type { Feature } from "../../shared/api/admin";
import type { UserLeague, UserLeagueInput } from "../../shared/api/leagues";

export interface YahooTokenInput {
  userId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface StoredYahooToken extends YahooTokenInput {
  version?: number;
}

export interface YahooTokenStorage {
  saveYahooToken(
    token: YahooTokenInput,
    options?: { expectedVersion?: number }
  ): Promise<StoredYahooToken>;
  getYahooToken(userId: string): Promise<StoredYahooToken | undefined>;
  deleteYahooToken(userId: string): Promise<void>;
}

export interface YahooConnectionInput extends YahooTokenInput {
  yahooGuid: string;
  displayName: string | null;
  email: string | null;
}

/** What a request's opening database call proves about the signed-in caller. */
export interface RequestAccess {
  /** The `sub` of the caller's Yahoo sign-in identity. */
  readonly yahooGuid: string;
  readonly displayName: string | null;
  /** The features the caller has been granted and may use right now (started, not ended). */
  readonly features: readonly Feature[];
}

export interface OwnerScopedStorage extends YahooTokenStorage {
  /**
   * Opens a request in one round trip: confirms the signed session is still
   * live and is a Yahoo sign-in, and reads ahead the league check and Yahoo
   * tokens the request is likely to need. Throws when the session is not live.
   */
  openRequest(leagueKey: string | null): Promise<RequestAccess>;
  saveYahooConnection(connection: YahooConnectionInput): Promise<StoredYahooToken>;
  /** Deletes the signed-in user's account and everything stored for it. */
  deleteAccount(): Promise<void>;
  /** The user's saved choices; empty choices when none were ever saved. */
  getPreferences(): Promise<Preferences>;
  savePreferences(preferences: Preferences): Promise<void>;
  /** The stat ids the user punts for a team; null when they never chose, empty when they chose none. */
  getPunts(leagueKey: string, teamKey: string): Promise<readonly string[] | null>;
  savePunts(leagueKey: string, teamKey: string, statIds: readonly string[]): Promise<void>;
  /** The user's stored leagues, newest season first. */
  listUserLeagues(): Promise<UserLeague[]>;
  /** Replaces all of the user's stored leagues in one transaction. */
  replaceUserLeagues(leagues: readonly UserLeagueInput[]): Promise<void>;
  /** Whether the league is in the user's stored leagues (`user_leagues`). */
  ownsLeague(leagueKey: string): Promise<boolean>;
}
