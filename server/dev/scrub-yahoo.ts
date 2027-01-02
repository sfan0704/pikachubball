/**
 * Removes names and personal details from a recorded Yahoo response while
 * keeping its structure, so the committed fixture is safe to publish and still
 * has the shape the parsers must handle.
 */

import { isAllowlistedLeagueId } from "./league-id-scan";

const OPAQUE_ID_KEYS = new Set(["guid", "manager_id"]);
// The chat identifiers lead to the league's group chat.
const DROPPED_KEYS = new Set(["email", "nickname", "sendbird_channel_url", "iris_group_chat_id"]);
// Transactions and ownership name teams under their own keys, outside the team resource.
const TEAM_NAME_KEYS = new Set([
  "source_team_name",
  "destination_team_name",
  "trader_team_name",
  "tradee_team_name",
  "owner_team_name",
]);
// Every link goes: some carry the league's invitation key, others identify people.
const URL = /^https?:\/\//;

/** Yahoo lists a resource's properties as sibling single-key objects in one array. */
const NAMED_RESOURCE_KEYS = [
  { idKey: "team_key", label: "Team" },
  { idKey: "league_key", label: "League" },
] as const;

class Pseudonyms {
  constructor(private readonly renumberLeagues: boolean) {}

  private readonly seen = new Map<string, string>();
  private readonly leagues = new Map<string, string>();
  readonly removed = new Set<string>();

  /**
   * The synthetic ID for a real league: 100001, 100002, … in first-seen order,
   * so distinct leagues stay distinct and references stay linked. Synthetic
   * IDs (examples, the seed league, small test numbers) pass through.
   */
  league(game: string | undefined, id: string): string {
    if (!this.renumberLeagues || isAllowlistedLeagueId(id)) {
      return id;
    }
    // Keyed by the full identity: the same numeric ID under two games is two
    // leagues and must not collapse to one synthetic ID.
    const key = `${game ?? ""}:${id}`;
    const existing = this.leagues.get(key);
    if (existing) {
      return existing;
    }
    const created = String(100001 + this.leagues.size);
    this.leagues.set(key, created);
    return created;
  }

  /** Text with every league identifier renumbered: keys, renew fields and page URLs. */
  renumberText(text: string): string {
    return text
      .replace(/\b(\d{3})\.l\.(\d+)\b/g, (_, game: string, id: string) => {
        return `${game}.l.${this.league(game, id)}`;
      })
      .replace(
        /(\brenewe?d?["'`]?\s*(?::\s*string\s*)?[:=]\s*\\?["'`]?(\d{3}))_(\d+)/g,
        (_, head: string, game: string, id: string) => {
          return `${head}_${this.league(game, id)}`;
        }
      )
      .replace(/\/nba\/(\d+)\//g, (_, id: string) => `/nba/${this.league(undefined, id)}/`);
  }

  /** The same input always maps to the same placeholder, so references stay linked. */
  of(prefix: string, value: string): string {
    this.removed.add(value);
    const key = `${prefix}:${value}`;
    const existing = this.seen.get(key);
    if (existing) {
      return existing;
    }
    const created = `${prefix}-${this.seen.size + 1}`;
    this.seen.set(key, created);
    return created;
  }

  drop(value: unknown): string {
    if (typeof value === "string") {
      this.removed.add(value);
    }
    return "scrubbed";
  }
}

function resourceLabel(siblings: readonly unknown[]): string | undefined {
  for (const { idKey, label } of NAMED_RESOURCE_KEYS) {
    if (siblings.some((item) => isRecord(item) && idKey in item)) {
      return label;
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The renumbered league identifier a field holds, or undefined for other fields. */
function scrubLeagueField(
  key: string,
  value: string,
  game: string | undefined,
  names: Pseudonyms
): string | undefined {
  if (key === "league_id" && /^\d+$/.test(value)) {
    return names.league(game, value);
  }
  const renew = /^(?:renew|renewed)$/.test(key) && /^(\d{3})_(\d+)$/.exec(value);
  return renew ? `${renew[1]}_${names.league(renew[1], renew[2] as string)}` : undefined;
}

/** The placeholder for a personal string, or undefined when the string can stay. */
function scrubString(
  key: string,
  value: string,
  label: string | undefined,
  game: string | undefined,
  names: Pseudonyms
): string | undefined {
  if (OPAQUE_ID_KEYS.has(key)) {
    return names.of(key, value);
  }
  if (TEAM_NAME_KEYS.has(key)) {
    return names.of("Team", value);
  }
  const league = scrubLeagueField(key, value, game, names);
  if (league !== undefined) {
    return league;
  }
  if (URL.test(value)) {
    names.drop(value);
    return "https://example.invalid/scrubbed";
  }
  const renumbered = names.renumberText(value);
  if (renumbered !== value) {
    return renumbered;
  }
  return key === "name" && label ? names.of(label, value) : undefined;
}

function scrubRecord(
  record: Record<string, unknown>,
  label: string | undefined,
  game: string | undefined,
  names: Pseudonyms
): Record<string, unknown> {
  const own =
    typeof record.league_key === "string" ? /^(\d{3})\.l\./.exec(record.league_key) : null;
  const leagueGame = own?.[1] ?? game;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    const replaced =
      typeof value === "string" ? scrubString(key, value, label, leagueGame, names) : undefined;
    if (DROPPED_KEYS.has(key)) {
      out[key] = names.drop(value);
    } else if (key === "league_id" && typeof value === "number") {
      out[key] = Number(names.league(leagueGame, String(value)));
    } else {
      out[key] = replaced ?? scrubValue(value, names, undefined, leagueGame);
    }
  }
  return out;
}

function scrubValue(value: unknown, names: Pseudonyms, label?: string, game?: string): unknown {
  if (Array.isArray(value)) {
    const siblings = value.flat();
    const siblingLabel = resourceLabel(siblings);
    // A league resource lists league_key and league_id as siblings; the key's
    // game is the context that keeps league_id renumbering collision-free.
    const keyed = siblings.find((item) => isRecord(item) && typeof item.league_key === "string") as
      Record<string, string> | undefined;
    const siblingGame = keyed ? /^(\d{3})\.l\./.exec(keyed.league_key)?.[1] : undefined;
    return value.map((item) => scrubValue(item, names, siblingLabel ?? label, siblingGame ?? game));
  }
  if (isRecord(value)) {
    return scrubRecord(value, label, game, names);
  }
  return value;
}

/**
 * Scrubs several responses with one set of placeholders, so the same team or
 * manager has the same placeholder in every file of a capture.
 */
export class YahooScrubber {
  private readonly names: Pseudonyms;

  /**
   * Committed recordings renumber league IDs by default. Private captures
   * (gitignored, shared by hand) pass `renumberLeagues: false` so their
   * request paths and context still match the real league.
   */
  constructor(options: { renumberLeagues?: boolean } = {}) {
    this.names = new Pseudonyms(options.renumberLeagues ?? true);
  }

  /** A copy of the response with names, identifiers, emails and links replaced. */
  scrub(response: unknown): unknown {
    return scrubValue(response, this.names);
  }

  /** Text (a request path, a README line) with league identifiers renumbered to match. */
  renumberText(text: string): string {
    return this.names.renumberText(text);
  }

  /** Personal values removed so far that still appear in the text, for a final check. */
  leaksIn(text: string): string[] {
    return [...this.names.removed].filter((value) => value.length >= 3 && text.includes(value));
  }

  /**
   * Removed values that survived as a whole field value in JSON text. Unlike
   * leaksIn, a team name that only appears inside other text, such as "Lakers"
   * inside a player's NBA team, does not count.
   */
  fieldLeaksIn(text: string): string[] {
    return [...this.names.removed].filter(
      (value) => value.length >= 3 && text.includes(JSON.stringify(value))
    );
  }
}
