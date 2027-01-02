import { z } from "zod";

/** Settings the Supabase sign-in flow needs. */
export interface HostedAuthConfig {
  readonly appOrigin: string;
  readonly supabaseUrl: string;
  readonly supabasePublishableKey: string;
  readonly secureCookies: boolean;
}

/** The Yahoo app's credentials, used to refresh and revoke Yahoo tokens. */
export interface YahooAppConfig {
  readonly clientId: string | null;
  readonly clientSecret: string | null;
  /** Sent as redirect_uri when refreshing tokens. */
  readonly providerRedirectUri: string | null;
  /** Yahoo Fantasy API base; the real one unless the local stand-in is in use. */
  readonly apiBaseUrl: string;
  /** Yahoo OAuth base (token, revoke, authorize); the real one unless the local stand-in is in use. */
  readonly oauthBaseUrl: string;
}

/** The local server's default listen address: this computer only. */
export const LOOPBACK_HOST = "127.0.0.1";

/**
 * The owner's Basketball Monster projections for their own agents (FAN-175).
 * The link is a credential: it is never logged or shown in an error.
 */
export interface BasketballMonsterConfig {
  /** The one Pikachu user (Supabase user id) whose agents see the projection tools. */
  readonly ownerUserId: string;
  /** The owner's daily projections CSV link. */
  readonly projectionsLink: URL;
}

/** The only page the daily projections link may point at. */
export const BASKETBALL_MONSTER_PROJECTIONS_PAGE =
  "https://basketballmonster.com/dailyprojections.aspx";

export const YAHOO_API_BASE_URL = "https://fantasysports.yahooapis.com/fantasy/v2";
export const YAHOO_OAUTH_BASE_URL = "https://api.login.yahoo.com";

/** All server configuration, parsed once at startup. */
export interface AppConfig {
  readonly nodeEnv: "development" | "production" | "test";
  readonly port: number;
  /**
   * The address the local server (`npm run dev`, `npm start`) listens on.
   * Loopback unless LISTEN_HOST opts in to another one, such as a LAN address
   * for testing on a phone. Vercel never uses it.
   */
  readonly listenHost: string;
  readonly trustProxy: boolean;
  /** The deployed commit, sent on every response so an old browser tab can tell it is out of date. */
  readonly buildId: string;
  readonly auth: HostedAuthConfig;
  /** 64 hex characters: the key for new token writes. */
  readonly encryptionKey: string;
  /** Version recorded with tokens written under `encryptionKey`; raised by one at each rotation. */
  readonly encryptionKeyVersion: number;
  /** The previous key (version - 1), set only while a key rotation is under way. */
  readonly encryptionKeyPrevious: string | null;
  readonly yahoo: YahooAppConfig;
  /**
   * Local development against the throwaway Supabase stack and the Yahoo
   * stand-in. Never true in production, and only with loopback addresses.
   */
  readonly localStack: boolean;
  /**
   * Where daily stats come from in local mode: the fixture league (the default,
   * for development and browser tests) or the Yahoo stand-in through the real
   * Yahoo source (the load test, which counts Yahoo calls). Null outside it.
   */
  readonly localDailyStats: "fixture" | "standin" | null;
  /**
   * In local mode, a time the server's clock stays at (epoch milliseconds), so
   * the browser tests see the same fixture dates on every day of the week.
   * Null means the real clock.
   */
  readonly localFixedTime: number | null;
  /** Off (null) unless both Basketball Monster variables are set and valid. */
  readonly basketballMonster: BasketballMonsterConfig | null;
  /**
   * Why Basketball Monster is off although a variable is set (one alone, or a
   * bad link or owner), for one startup warning; null when off by choice or on.
   * Never holds the link.
   */
  readonly basketballMonsterProblem: string | null;
  /**
   * The scheduled projections check (FAN-191): the `projections_recorder`
   * database connection. Null leaves it off; it needs Basketball Monster on.
   */
  readonly projectionsRecorderDatabaseUrl: string | null;
  /** Why the recorder connection was set but left off; logged once at startup, never with its value. */
  readonly projectionsRecorderProblem: string | null;
  /**
   * The shared secret the Supabase timer sends to start a projections check.
   * Null means only the owner's agent can start one.
   */
  readonly projectionsTriggerSecret: string | null;
  /** Why the trigger secret was set but ignored; logged once at startup, never with its value. */
  readonly projectionsTriggerProblem: string | null;
}

const hexKey = z
  .string()
  .regex(/^[a-fA-F0-9]{64}$/, "must be exactly 64 hex characters (32 bytes)");

const optionalTrimmed = z
  .string()
  .optional()
  .transform((value) => (value?.trim() ? value.trim() : null));

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  LISTEN_HOST: optionalTrimmed.transform((value) => value ?? LOOPBACK_HOST),
  // Set per deployment by the Deploy workflow (vercel deploy --env), so health shows the exact commit.
  DEPLOYED_COMMIT: optionalTrimmed,
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  APP_ORIGIN: z.string().optional(),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().trim().min(1, "is required"),
  ENCRYPTION_KEY: hexKey,
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).max(32767).default(1),
  ENCRYPTION_KEY_PREVIOUS: hexKey.optional(),
  LOCAL_STACK: z
    .string()
    .optional()
    .transform((value) => value === "true"),
  LOCAL_DAILY_STATS: z.enum(["fixture", "standin"]).optional(),
  LOCAL_FIXED_TIME: z.iso.datetime().optional(),
  YAHOO_API_BASE_URL: optionalTrimmed,
  YAHOO_OAUTH_BASE_URL: optionalTrimmed,
  YAHOO_CLIENT_ID: optionalTrimmed,
  YAHOO_CLIENT_SECRET: optionalTrimmed,
  BBM_OWNER_USER_ID: optionalTrimmed,
  // Never echoed: a bad link is reported without its value.
  BBM_PROJECTIONS_URL: optionalTrimmed,
  // Never echoed either: it holds the recorder role's password.
  PROJECTIONS_RECORDER_DATABASE_URL: optionalTrimmed,
  // Never echoed: it starts a projections check.
  PROJECTIONS_TRIGGER_SECRET: optionalTrimmed,
  YAHOO_PROVIDER_REDIRECT_URI: z
    .string()
    .url()
    .optional()
    .transform((value) => value ?? null),
});

function isLoopbackHttp(url: URL): boolean {
  return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}

/** An origin with no credentials, path, query or fragment; HTTPS except loopback outside production. */
function parseOrigin(value: string, name: string, allowLoopback: boolean): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute URL`);
  }
  if (url.protocol !== "https:" && !(allowLoopback && isLoopbackHttp(url))) {
    throw new Error(`${name} must use HTTPS`);
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error(`${name} must be an origin without credentials or a path`);
  }
  return url.origin;
}

const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/;

/** Whether a configured origin points at a hosted (non-loopback) address. */
function isHostedOrigin(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  try {
    const { hostname } = new URL(value);
    const loopback =
      hostname === "localhost" || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname);
    return !loopback;
  } catch {
    return false; // parseOrigin reports the malformed value by name.
  }
}

/**
 * Refuses a hosted deployment running as development: secure cookies, rate
 * limits and (off the current host) CSP/HSTS all key off NODE_ENV, so a
 * missing value must fail loudly instead of silently weakening the posture.
 * Test is exempt — config tests build prod-shaped config under test.
 */
function checkNodeEnv(values: z.infer<typeof environmentSchema>): void {
  if (values.NODE_ENV !== "development") {
    return;
  }
  if (isHostedOrigin(values.APP_ORIGIN) || isHostedOrigin(values.SUPABASE_URL)) {
    throw new Error(
      "NODE_ENV must be production when APP_ORIGIN or SUPABASE_URL is a hosted address; " +
        "refusing to start as development"
    );
  }
}

/**
 * Local mode swaps in the stand-in for Yahoo and a throwaway Supabase stack. It
 * must never reach production, never point at a hosted project, and the Yahoo
 * addresses and local-only settings can't be set at all outside it.
 */
function checkLocalStack(values: z.infer<typeof environmentSchema>, production: boolean): void {
  const overrides = {
    YAHOO_API_BASE_URL: values.YAHOO_API_BASE_URL,
    YAHOO_OAUTH_BASE_URL: values.YAHOO_OAUTH_BASE_URL,
  };
  if (!values.LOCAL_STACK) {
    const localOnly = {
      ...overrides,
      LOCAL_DAILY_STATS: values.LOCAL_DAILY_STATS,
      LOCAL_FIXED_TIME: values.LOCAL_FIXED_TIME,
    };
    for (const [name, value] of Object.entries(localOnly)) {
      if (value) {
        throw new Error(`Invalid configuration: ${name} can only be set with LOCAL_STACK=true`);
      }
    }
    return;
  }
  if (production) {
    throw new Error("Invalid configuration: LOCAL_STACK cannot be used in production");
  }
  const addresses = { SUPABASE_URL: values.SUPABASE_URL, ...overrides };
  for (const [name, value] of Object.entries(addresses)) {
    if (!value || !LOOPBACK.test(value)) {
      throw new Error(
        `Invalid configuration: with LOCAL_STACK=true, ${name} must be a local http://localhost or http://127.0.0.1 address`
      );
    }
  }
}

/** Rules that span several variables, which the per-variable schema can't express. */
function checkKeys(values: z.infer<typeof environmentSchema>, production: boolean): void {
  checkLocalStack(values, production);
  if (values.ENCRYPTION_KEY_PREVIOUS && values.ENCRYPTION_KEY_VERSION < 2) {
    throw new Error(
      "Invalid configuration: ENCRYPTION_KEY_PREVIOUS needs ENCRYPTION_KEY_VERSION of 2 or more"
    );
  }
  // A legacy eyJ… key can be the service-role key, which the server must never
  // hold; production's legacy keys are disabled, so only the new format is valid.
  const key = values.SUPABASE_PUBLISHABLE_KEY;
  if (production && !key.startsWith("sb_publishable_")) {
    throw new Error("Invalid configuration: SUPABASE_PUBLISHABLE_KEY has an unsupported format");
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether the link is exactly the daily projections page with one `exportcsv`
 * value, so a mistyped variable can never send the server elsewhere.
 */
function projectionsLinkOf(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const keys = [...url.searchParams.keys()];
  const valid =
    `${url.origin}${url.pathname}` === BASKETBALL_MONSTER_PROJECTIONS_PAGE &&
    url.username === "" &&
    url.password === "" &&
    url.hash === "" &&
    keys.length === 1 &&
    keys[0] === "exportcsv" &&
    (url.searchParams.get("exportcsv") ?? "").trim() !== "";
  return valid ? url : null;
}

/**
 * Basketball Monster is on with both variables valid. A half-finished or bad
 * setup leaves only it off, with the reason for a startup warning, so setting
 * the variables one at a time can never stop the app from starting.
 */
function basketballMonster(values: z.infer<typeof environmentSchema>): {
  config: BasketballMonsterConfig | null;
  problem: string | null;
} {
  const owner = values.BBM_OWNER_USER_ID;
  const link = values.BBM_PROJECTIONS_URL;
  if (owner === null && link === null) {
    return { config: null, problem: null };
  }
  if (owner === null || link === null) {
    const missing = owner === null ? "BBM_OWNER_USER_ID" : "BBM_PROJECTIONS_URL";
    return { config: null, problem: `${missing} isn't set` };
  }
  if (!UUID.test(owner)) {
    return { config: null, problem: "BBM_OWNER_USER_ID isn't a user id" };
  }
  const projectionsLink = projectionsLinkOf(link);
  if (projectionsLink === null) {
    return {
      config: null,
      problem: `BBM_PROJECTIONS_URL isn't ${BASKETBALL_MONSTER_PROJECTIONS_PAGE} with one exportcsv value`,
    };
  }
  return { config: { ownerUserId: owner, projectionsLink }, problem: null };
}

/**
 * The recorder's connection: Postgres over TLS as the `projections_recorder`
 * role, and only alongside Basketball Monster. A bad value leaves the
 * collector off with a reason, named without the value (it holds a password),
 * so a half-finished setup never stops the app.
 */
function projectionsRecorder(
  values: z.infer<typeof environmentSchema>
): Pick<AppConfig, "projectionsRecorderDatabaseUrl" | "projectionsRecorderProblem"> {
  const value = values.PROJECTIONS_RECORDER_DATABASE_URL;
  const off = (problem: string | null) => ({
    projectionsRecorderDatabaseUrl: null,
    projectionsRecorderProblem: problem,
  });
  if (value === null) {
    return off(null);
  }
  if (values.BBM_PROJECTIONS_URL === null) {
    return off("PROJECTIONS_RECORDER_DATABASE_URL needs BBM_PROJECTIONS_URL");
  }
  const problem =
    "PROJECTIONS_RECORDER_DATABASE_URL must be a postgresql:// URL for the projections_recorder role with sslmode=require";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return off(problem);
  }
  const role = decodeURIComponent(url.username).split(".")[0];
  const valid =
    url.protocol === "postgresql:" &&
    role === "projections_recorder" &&
    url.password !== "" &&
    url.searchParams.get("sslmode") === "require";
  return valid
    ? { projectionsRecorderDatabaseUrl: value, projectionsRecorderProblem: null }
    : off(problem);
}

/**
 * The Supabase timer's secret: at least 32 URL-safe characters, so it can't be
 * guessed and travels in a header unchanged. Anything else is ignored with a reason.
 */
function projectionsTrigger(
  values: z.infer<typeof environmentSchema>
): Pick<AppConfig, "projectionsTriggerSecret" | "projectionsTriggerProblem"> {
  const value = values.PROJECTIONS_TRIGGER_SECRET;
  if (value === null || /^[A-Za-z0-9_-]{32,}$/.test(value)) {
    return { projectionsTriggerSecret: value, projectionsTriggerProblem: null };
  }
  return {
    projectionsTriggerSecret: null,
    projectionsTriggerProblem:
      "PROJECTIONS_TRIGGER_SECRET must be at least 32 letters, digits, '-' or '_'",
  };
}

/** Local mode's daily-stats source: the fixture unless the load test asks for the stand-in. */
function localDailyStats(values: z.infer<typeof environmentSchema>): AppConfig["localDailyStats"] {
  if (!values.LOCAL_STACK) {
    return null;
  }
  return values.LOCAL_DAILY_STATS ?? "fixture";
}

/** The time local mode fixes the server's clock at, if any. */
function localFixedTime(values: z.infer<typeof environmentSchema>): number | null {
  return values.LOCAL_FIXED_TIME ? Date.parse(values.LOCAL_FIXED_TIME) : null;
}

/**
 * Parses and validates the configuration once. Throws a single error naming
 * every problem, so the app refuses to start on bad configuration.
 */
export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`);
    throw new Error(`Invalid configuration: ${problems.join("; ")}`);
  }
  const values = parsed.data;
  const production = values.NODE_ENV === "production";
  checkNodeEnv(values);
  checkKeys(values, production);
  const publishableKey = values.SUPABASE_PUBLISHABLE_KEY;
  const projections = basketballMonster(values);

  return {
    nodeEnv: values.NODE_ENV,
    port: values.PORT,
    listenHost: values.LISTEN_HOST,
    trustProxy: production || values.TRUST_PROXY,
    buildId: values.DEPLOYED_COMMIT ?? "development",
    auth: {
      appOrigin: parseOrigin(
        values.APP_ORIGIN ?? "http://localhost:5000",
        "APP_ORIGIN",
        !production
      ),
      supabaseUrl: parseOrigin(
        values.SUPABASE_URL ?? "http://127.0.0.1:54321",
        "SUPABASE_URL",
        !production
      ),
      supabasePublishableKey: publishableKey,
      secureCookies: production,
    },
    encryptionKey: values.ENCRYPTION_KEY,
    encryptionKeyVersion: values.ENCRYPTION_KEY_VERSION,
    encryptionKeyPrevious: values.ENCRYPTION_KEY_PREVIOUS ?? null,
    yahoo: {
      clientId: values.YAHOO_CLIENT_ID,
      clientSecret: values.YAHOO_CLIENT_SECRET,
      providerRedirectUri: values.YAHOO_PROVIDER_REDIRECT_URI,
      apiBaseUrl: values.YAHOO_API_BASE_URL ?? YAHOO_API_BASE_URL,
      oauthBaseUrl: values.YAHOO_OAUTH_BASE_URL ?? YAHOO_OAUTH_BASE_URL,
    },
    localStack: values.LOCAL_STACK,
    localDailyStats: localDailyStats(values),
    localFixedTime: localFixedTime(values),
    basketballMonster: projections.config,
    basketballMonsterProblem: projections.problem,
    ...projectionsRecorder(values),
    ...projectionsTrigger(values),
  };
}
