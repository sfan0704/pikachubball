/**
 * What a section of the daily report is, and how sections write facts, so
 * every section plugs into `get_daily_report` the same way (FAN-221).
 */
import { createHash } from "node:crypto";
import type { Check, TeamTable } from "../../shared/domain";
import type { ToolContext } from "./agent-tool";
import { SOURCE } from "./tool-values";
import type { AskedTrade } from "./trade-inputs";

/** What the tool has already checked and read before it runs a section. */
export interface ReportRequest {
  readonly leagueKey: string;
  /** The user's own team. */
  readonly teamKey: string;
  /** Stat ids of the categories the user punts; empty for "none". */
  readonly punts: ReadonlySet<string>;
  /** The current week's table, with the league's settings and pairings. */
  readonly table: TeamTable;
  /** The last finished NBA day, US Eastern. */
  readonly reportDate: string;
  /** The first day of the league's first scoring week; null when Yahoo doesn't date it. */
  readonly seasonStart: string | null;
  /** The trade to evaluate; null in every section but `trade`. */
  readonly trade: AskedTrade | null;
  /** Whether the Analytics screen asks: a section then adds what only the screen shows. */
  readonly forScreen: boolean;
}

/** What a section gives back; the tool adds everything the sections share. */
export interface SectionResult {
  readonly fetchedAt: readonly string[];
  /**
   * The Yahoo data the section's facts come from, for the data fingerprint
   * only; it is never returned. Leave out fetch times and anything the section
   * doesn't use, so the fingerprint changes only when the facts' data does.
   */
  readonly data: unknown;
  /** The section's own fields of the tool result. */
  readonly body: object;
}

/** One section of the report. */
export type ReportSection = (
  request: ReportRequest,
  context: ToolContext
) => Promise<SectionResult>;

/** Where a finding comes from: Pikachu's rules, worked out from Yahoo's numbers. */
export const RULES_SOURCE = "Pikachu rules";

/**
 * How far a fact can be trusted: read or measured, a pace rather than a
 * result, or not checked because data was missing.
 */
export type FactStatus = "verified" | "estimate" | "not-checked";

/** Numbers read from Yahoo as one fact. The id is the subject's key and what the fact is, for example "466.p.1.line". */
export function yahooFact<Data extends object>(id: string, data: Data) {
  return { id, source: SOURCE, status: "verified" as FactStatus, ...data };
}

/** A rule's answer as a fact: "not checked" is its status too, never a "no". An answer built on a pace is an estimate. */
export function findingFact<Numbers extends object>(
  id: string,
  { result, numbers }: Check<Numbers>,
  measured: Exclude<FactStatus, "not-checked"> = "verified"
) {
  const status: FactStatus = result === "not-checked" ? "not-checked" : measured;
  return { id, source: RULES_SOURCE, status, result, numbers };
}

/** Something Pikachu worked out that isn't a yes or no, such as a place in a ranking, as a fact. */
export function workedOutFact<Data extends object>(id: string, status: FactStatus, data: Data) {
  return { id, source: RULES_SOURCE, status, ...data };
}

/** The same value with every object's keys in one order, so equal data always reads the same. */
function inKeyOrder(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(inKeyOrder);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, inKeyOrder(item)])
    );
  }
  return value;
}

/** A short hash of the data behind a section: two reports with the same one were built from the same data. */
export function dataFingerprint(data: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(inKeyOrder(data)))
    .digest("hex")
    .slice(0, 16);
}

/** Every number with at most 3 decimals: enough to judge by, and what an agent can quote exactly as given. */
export function rounded(value: unknown): unknown {
  if (typeof value === "number") {
    return Math.round(value * 1000) / 1000;
  }
  if (Array.isArray(value)) {
    return value.map(rounded);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rounded(item)]));
  }
  return value;
}
