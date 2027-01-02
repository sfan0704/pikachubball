import { describe, expect, it } from "vitest";
import { loadConfig } from "../../../../server/config/config";

const VALID_KEY = "0123456789abcdef".repeat(4);
const OTHER_KEY = "fedcba9876543210".repeat(4);

/** The smallest environment the server accepts. */
function minimalEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    ENCRYPTION_KEY: VALID_KEY,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    ...overrides,
  };
}

describe("loadConfig", () => {
  it("starts without a database password or legacy session secret", () => {
    const config = loadConfig(minimalEnvironment({ PORT: "5000" }));

    expect(config.port).toBe(5000);
    expect(config).not.toHaveProperty("DATABASE_URL");
    expect(config).not.toHaveProperty("SESSION_SECRET");
  });

  it("uses the retained local defaults", () => {
    const config = loadConfig({
      ENCRYPTION_KEY: VALID_KEY,
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    });

    expect(config.nodeEnv).toBe("development");
    expect(config.port).toBe(5000);
    expect(config.trustProxy).toBe(false);
    expect(config.auth.appOrigin).toBe("http://localhost:5000");
    expect(config.auth.supabaseUrl).toBe("http://127.0.0.1:54321");
    expect(config.auth.secureCookies).toBe(false);
  });

  it("listens on loopback unless LISTEN_HOST opts in to another address", () => {
    expect(loadConfig(minimalEnvironment()).listenHost).toBe("127.0.0.1");
    expect(loadConfig(minimalEnvironment({ LISTEN_HOST: " " })).listenHost).toBe("127.0.0.1");
    expect(loadConfig(minimalEnvironment({ LISTEN_HOST: "192.168.1.20" })).listenHost).toBe(
      "192.168.1.20"
    );
  });

  it("accepts only a 32-byte hexadecimal token key", () => {
    expect(() => loadConfig(minimalEnvironment({ ENCRYPTION_KEY: "z".repeat(64) }))).toThrow(
      /ENCRYPTION_KEY/
    );
  });

  it("accepts a previous key only in the same format, and leaves it unset by default", () => {
    expect(loadConfig(minimalEnvironment()).encryptionKeyPrevious).toBeNull();
    expect(
      loadConfig(
        minimalEnvironment({ ENCRYPTION_KEY_PREVIOUS: OTHER_KEY, ENCRYPTION_KEY_VERSION: "2" })
      ).encryptionKeyPrevious
    ).toBe(OTHER_KEY);
    expect(() => loadConfig(minimalEnvironment({ ENCRYPTION_KEY_PREVIOUS: "short" }))).toThrow(
      /ENCRYPTION_KEY_PREVIOUS/
    );
  });

  it("defaults the key version to 1 and refuses a previous key without a newer version", () => {
    expect(loadConfig(minimalEnvironment()).encryptionKeyVersion).toBe(1);
    expect(() => loadConfig(minimalEnvironment({ ENCRYPTION_KEY_PREVIOUS: OTHER_KEY }))).toThrow(
      /ENCRYPTION_KEY_VERSION/
    );
  });

  it("requires the Supabase publishable key", () => {
    expect(() => loadConfig({ NODE_ENV: "test", ENCRYPTION_KEY: VALID_KEY })).toThrow(
      /SUPABASE_PUBLISHABLE_KEY/
    );
  });

  it("names every problem in one error", () => {
    expect(() => loadConfig({ NODE_ENV: "test" })).toThrow(
      /ENCRYPTION_KEY.*SUPABASE_PUBLISHABLE_KEY|SUPABASE_PUBLISHABLE_KEY.*ENCRYPTION_KEY/
    );
  });

  it("keeps Yahoo refresh credentials together under the yahoo section", () => {
    const config = loadConfig(
      minimalEnvironment({
        YAHOO_CLIENT_ID: " client-id ",
        YAHOO_CLIENT_SECRET: "client-secret",
        YAHOO_PROVIDER_REDIRECT_URI: "https://project.supabase.co/auth/v1/callback",
      })
    );

    expect(config.yahoo).toEqual({
      clientId: "client-id",
      clientSecret: "client-secret",
      providerRedirectUri: "https://project.supabase.co/auth/v1/callback",
      apiBaseUrl: "https://fantasysports.yahooapis.com/fantasy/v2",
      oauthBaseUrl: "https://api.login.yahoo.com",
    });
  });

  it("leaves Yahoo credentials null when unset", () => {
    expect(loadConfig(minimalEnvironment()).yahoo).toEqual({
      clientId: null,
      clientSecret: null,
      providerRedirectUri: null,
      apiBaseUrl: "https://fantasysports.yahooapis.com/fantasy/v2",
      oauthBaseUrl: "https://api.login.yahoo.com",
    });
  });

  it("rejects an invalid Yahoo provider redirect", () => {
    expect(() =>
      loadConfig(minimalEnvironment({ YAHOO_PROVIDER_REDIRECT_URI: "not-a-url" }))
    ).toThrow(/YAHOO_PROVIDER_REDIRECT_URI/);
  });

  describe("local stack", () => {
    const local = (overrides: NodeJS.ProcessEnv = {}) =>
      minimalEnvironment({
        LOCAL_STACK: "true",
        SUPABASE_URL: "http://127.0.0.1:54321",
        YAHOO_API_BASE_URL: "http://127.0.0.1:5090/fantasy/v2",
        YAHOO_OAUTH_BASE_URL: "http://127.0.0.1:5090",
        ...overrides,
      });

    it("is off by default and points Yahoo at the stand-in only when on", () => {
      expect(loadConfig(minimalEnvironment()).localStack).toBe(false);

      const config = loadConfig(local());

      expect(config.localStack).toBe(true);
      expect(config.yahoo.apiBaseUrl).toBe("http://127.0.0.1:5090/fantasy/v2");
      expect(config.yahoo.oauthBaseUrl).toBe("http://127.0.0.1:5090");
    });

    it("refuses production, a hosted Supabase project and a hosted Yahoo address", () => {
      expect(() => loadConfig(local({ NODE_ENV: "production" }))).toThrow(/production/);
      expect(() => loadConfig(local({ SUPABASE_URL: "https://project.supabase.co" }))).toThrow(
        /SUPABASE_URL must be a local/
      );
      expect(() =>
        loadConfig(local({ YAHOO_API_BASE_URL: "https://fantasysports.yahooapis.com/fantasy/v2" }))
      ).toThrow(/YAHOO_API_BASE_URL must be a local/);
      expect(() => loadConfig(local({ YAHOO_OAUTH_BASE_URL: undefined }))).toThrow(
        /YAHOO_OAUTH_BASE_URL must be a local/
      );
    });

    it("lets nothing change the Yahoo addresses outside it", () => {
      expect(() =>
        loadConfig(minimalEnvironment({ YAHOO_API_BASE_URL: "http://127.0.0.1:5090" }))
      ).toThrow(/only be set with LOCAL_STACK=true/);
      expect(() =>
        loadConfig(
          minimalEnvironment({
            NODE_ENV: "production",
            YAHOO_OAUTH_BASE_URL: "https://evil.example",
          })
        )
      ).toThrow(/only be set with LOCAL_STACK=true/);
    });

    it("serves daily stats from the fixture unless the load test asks for the stand-in", () => {
      expect(loadConfig(minimalEnvironment()).localDailyStats).toBeNull();
      expect(loadConfig(local()).localDailyStats).toBe("fixture");
      expect(loadConfig(local({ LOCAL_DAILY_STATS: "standin" })).localDailyStats).toBe("standin");
      expect(() => loadConfig(local({ LOCAL_DAILY_STATS: "yahoo" }))).toThrow(/LOCAL_DAILY_STATS/);
      expect(() => loadConfig(minimalEnvironment({ LOCAL_DAILY_STATS: "standin" }))).toThrow(
        /LOCAL_DAILY_STATS can only be set with LOCAL_STACK=true/
      );
    });

    it("fixes the local server's clock only when asked, and only in local mode", () => {
      expect(loadConfig(local()).localFixedTime).toBeNull();
      expect(
        loadConfig(local({ LOCAL_FIXED_TIME: "2026-11-11T20:00:00.000Z" })).localFixedTime
      ).toBe(Date.parse("2026-11-11T20:00:00.000Z"));
      expect(() => loadConfig(local({ LOCAL_FIXED_TIME: "Wednesday" }))).toThrow(
        /LOCAL_FIXED_TIME/
      );
      expect(() =>
        loadConfig(minimalEnvironment({ LOCAL_FIXED_TIME: "2026-11-11T20:00:00.000Z" }))
      ).toThrow(/LOCAL_FIXED_TIME can only be set with LOCAL_STACK=true/);
    });
  });

  describe("origins", () => {
    it("accepts exact HTTPS origins and rejects path-bearing ones", () => {
      const config = loadConfig(
        minimalEnvironment({
          APP_ORIGIN: "https://basketball.example.test",
          SUPABASE_URL: "https://basketball-project.supabase.co",
        })
      );
      expect(config.auth).toMatchObject({
        appOrigin: "https://basketball.example.test",
        supabaseUrl: "https://basketball-project.supabase.co",
      });

      expect(() =>
        loadConfig(minimalEnvironment({ APP_ORIGIN: "https://basketball.example.test/unexpected" }))
      ).toThrow(/origin without/);
    });

    it("allows loopback http outside production and refuses it in production", () => {
      expect(() =>
        loadConfig(minimalEnvironment({ APP_ORIGIN: "http://localhost:5001" }))
      ).not.toThrow();
      expect(() =>
        loadConfig(
          minimalEnvironment({
            NODE_ENV: "production",
            APP_ORIGIN: "http://localhost:5001",
            SUPABASE_URL: "https://p.supabase.co",
          })
        )
      ).toThrow(/must use HTTPS/);
    });
  });

  describe("hosted deployment without NODE_ENV=production", () => {
    it.each([
      ["APP_ORIGIN", { APP_ORIGIN: "https://basketball.example.test" }],
      ["SUPABASE_URL", { SUPABASE_URL: "https://p.supabase.co" }],
    ])("refuses to start as development with a hosted %s", (_name, overrides) => {
      for (const nodeEnv of [undefined, "development"]) {
        expect(() =>
          loadConfig({
            ENCRYPTION_KEY: VALID_KEY,
            SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
            ...(nodeEnv ? { NODE_ENV: nodeEnv } : {}),
            ...overrides,
          })
        ).toThrow(/NODE_ENV must be production/);
      }
    });

    it("still starts under test with prod-shaped variables", () => {
      expect(() =>
        loadConfig(
          minimalEnvironment({
            APP_ORIGIN: "https://basketball.example.test",
            SUPABASE_URL: "https://p.supabase.co",
          })
        )
      ).not.toThrow();
    });

    it("still starts as development against loopback origins", () => {
      const config = loadConfig({
        ENCRYPTION_KEY: VALID_KEY,
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
        APP_ORIGIN: "http://localhost:5000",
        SUPABASE_URL: "http://127.0.0.1:54321",
      });
      expect(config.nodeEnv).toBe("development");
    });

    it.each(["https://[::1]:5000", "https://127.0.0.2:5000"])(
      "still starts as development against the loopback origin %s",
      (appOrigin) => {
        expect(() =>
          loadConfig({
            ENCRYPTION_KEY: VALID_KEY,
            SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
            APP_ORIGIN: appOrigin,
          })
        ).not.toThrow();
      }
    );
  });

  describe("production", () => {
    const production = (overrides: NodeJS.ProcessEnv = {}) =>
      minimalEnvironment({
        NODE_ENV: "production",
        APP_ORIGIN: "https://basketball.example.test",
        SUPABASE_URL: "https://p.supabase.co",
        ...overrides,
      });

    it("turns on secure cookies and the proxy setting", () => {
      const config = loadConfig(production());
      expect(config.auth.secureCookies).toBe(true);
      expect(config.trustProxy).toBe(true);
    });

    it.each([
      ["a secret key", "sb_secret_leaked"],
      // FAN-214: a legacy JWT key may be the service-role key.
      ["a legacy JWT key", "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig"],
    ])("rejects %s as the publishable key", (_case, key) => {
      expect(() => loadConfig(production({ SUPABASE_PUBLISHABLE_KEY: key }))).toThrow(
        /unsupported format/
      );
    });
  });

  it("trusts the proxy outside production only when asked", () => {
    expect(loadConfig(minimalEnvironment({ TRUST_PROXY: "true" })).trustProxy).toBe(true);
    expect(loadConfig(minimalEnvironment({ TRUST_PROXY: "false" })).trustProxy).toBe(false);
  });

  it("takes the build id from the deployed commit, or says it is a development build", () => {
    expect(loadConfig(minimalEnvironment()).buildId).toBe("development");
    expect(loadConfig(minimalEnvironment({ DEPLOYED_COMMIT: "abc1234" })).buildId).toBe("abc1234");
    expect(loadConfig(minimalEnvironment({ DEPLOYED_COMMIT: "  " })).buildId).toBe("development");
  });
});
