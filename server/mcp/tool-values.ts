/**
 * How agent tools write values: a missing value is `null` with the reason it
 * is missing, never 0; categories are the league's own, by stat id and name;
 * every result says where it came from and when.
 */
import {
  categoryEntry,
  type CategoryEntry,
  type GameState,
  type LeagueCategory,
  type MissingKind,
  type StatLine,
} from "../../shared/domain";

/** Where every tool's data comes from. */
export const SOURCE = "Yahoo Fantasy";

/** Why a value is missing, in the words tool results use. */
export type MissingReason = "no-game" | "did-not-play" | "not-yet-played" | "unavailable";

const REASONS: Readonly<Record<MissingKind, MissingReason>> = {
  noGame: "no-game",
  didNotPlay: "did-not-play",
  notYetPlayed: "not-yet-played",
  unavailable: "unavailable",
};

/** Why a value of this kind is missing, in the words tool results use. */
export function missingReason(kind: MissingKind): MissingReason {
  return REASONS[kind];
}

/** A value as a tool returns it: measured, or null with why. */
export type AgentValue =
  | { readonly value: number; readonly numerator?: number; readonly denominator?: number }
  | {
      readonly value: null;
      readonly reason: MissingReason;
      readonly numerator?: number;
      readonly denominator?: number;
    };

/** A total or average the app knows or doesn't: null is unavailable, never 0. */
export function knownValue(value: number | null | undefined): AgentValue {
  return value === null || value === undefined ? { value: null, reason: "unavailable" } : { value };
}

/** A league setting as a tool returns it: Yahoo's value, or null with why when Yahoo sent none. */
export function knownSetting<T extends string | number | boolean | object>(
  value: T | null
): { readonly value: T } | { readonly value: null; readonly reason: "unavailable" } {
  return value === null ? { value: null, reason: "unavailable" } : { value };
}

/** One category of a player's line; a ratio also gives its two parts (makes and attempts). */
export function entryValue(entry: CategoryEntry): AgentValue {
  if (entry.kind !== "value") {
    return { value: null, reason: REASONS[entry.kind] };
  }
  const parts = entry.parts ? { numerator: entry.parts.top, denominator: entry.parts.bottom } : {};
  return entry.value === null
    ? { value: null, reason: "unavailable", ...parts }
    : { value: entry.value, ...parts };
}

/** A line in each of the league's categories, by stat id. */
export function lineValues(
  line: StatLine,
  categories: readonly LeagueCategory[]
): Record<string, AgentValue> {
  return Object.fromEntries(
    categories.map((category) => [category.statId, entryValue(categoryEntry(line, category))])
  );
}

/** Values keyed by stat id, each known or unavailable, in the league's categories. */
export function categoryValues(
  values: Readonly<Record<string, number | null | undefined>>,
  categories: readonly LeagueCategory[]
): Record<string, AgentValue> {
  return Object.fromEntries(
    categories.map((category) => [category.statId, knownValue(values[category.statId])])
  );
}

/** The league's categories as tools describe them: which way wins, and how a ratio is built. */
export function categoriesOut(categories: readonly LeagueCategory[]) {
  return categories.map((category) => ({
    statId: category.statId,
    name: category.displayName,
    wins: category.direction === "higher" ? "higher" : "lower",
    ...(category.makeup.kind === "ratio"
      ? {
          ratio: {
            numeratorStatId: category.makeup.topStatId,
            denominatorStatId: category.makeup.bottomStatId,
          },
        }
      : {}),
  }));
}

/** A game's state for a tool result; null when the player's team has no game that day. */
export function gameOut(state: GameState | null | undefined) {
  if (!state || state.kind === "noGame") {
    return null;
  }
  switch (state.kind) {
    case "scheduled":
      return { state: "scheduled", tipOff: state.tipOff };
    case "live":
      return {
        state: "live",
        tipOff: state.tipOff,
        progress:
          state.progress.kind === "clock"
            ? {
                period: state.progress.period,
                clock: state.progress.clock,
                score: `${state.progress.ownScore}-${state.progress.opponentScore}`,
              }
            : { text: state.progress.text },
      };
    case "final":
      return {
        state: "final",
        tipOff: state.tipOff,
        result: state.result,
        score: `${state.ownScore}-${state.opponentScore}`,
      };
  }
}

/** A tool's result: its source, the oldest of the fetch times it was built from, and its data. */
export function withSource<T extends object>(fetchedAt: readonly string[], data: T) {
  const oldest = [...fetchedAt].sort()[0];
  if (oldest === undefined) {
    throw new Error("A tool result needs at least one fetch time");
  }
  return { source: SOURCE, fetchedAt: oldest, ...data };
}
