/**
 * How the projection tools write values: the same shapes as the Yahoo tools,
 * with the reasons a projection can be missing.
 */
import type { NbaGame } from "../../shared/api/daily-stats-values";
import {
  categoryEntry,
  categoryTotal,
  lineOf,
  measured,
  type LeagueCategory,
  type StatLine,
  type StatTotals,
} from "../../shared/domain";
import type { DailyProjection, ProjectedPlayer } from "../services/projections-service";
import { AppError } from "../../shared/api/errors";
import type { AgentCallLimit } from "./agent-call-limit";
import { gameOut, SOURCE } from "./tool-values";

/** Where projection results come from. */
export const PROJECTION_SOURCE = `${SOURCE} + Basketball Monster`;

/** Basketball Monster tool calls the owner's agents may make a minute; each is one read of the file. */
export const PROJECTION_CALLS_PER_MINUTE = 10;

/** Why a projected value is missing. */
export type ProjectionReason =
  | "no-game-tonight"
  | "not-in-basketball-monster"
  | "category-not-projected"
  | "no-projected-attempts"
  | "unmatched"
  | "no-per-game-source"
  | "unavailable";

/** A projected value: a number (with a ratio's makes and attempts), or null with why. */
export type ProjectedValue =
  | { readonly value: number; readonly numerator?: number; readonly denominator?: number }
  | { readonly value: null; readonly reason: ProjectionReason };

/** A missing projection. */
export function missingProjection(reason: ProjectionReason): ProjectedValue {
  return { value: null, reason };
}

/** What every rest-of-week value is while Basketball Monster gives only today's file. */
export const NO_PER_GAME_SOURCE = missingProjection("no-per-game-source");

/** Counts one Basketball Monster call for the owner; RATE_LIMITED past the limit. */
export function takeProjectionCall(callLimit: AgentCallLimit, userId: string): void {
  const retryAfterSeconds = callLimit.take(userId);
  if (retryAfterSeconds !== null) {
    throw new AppError("RATE_LIMITED", "Too many projection calls", { retryAfterSeconds });
  }
}

/** A projection as a stat line, so the league's categories read it like Yahoo's lines. */
export function projectionLine(projection: DailyProjection): StatLine {
  return lineOf(
    Object.fromEntries(
      Object.entries(projection.stats).map(([statId, value]) => [statId, measured(value)])
    )
  );
}

/** Why a ratio has no value: zero projected attempts (a 0-minute line), or a part the file doesn't have. */
function missingRatioReason(
  projection: DailyProjection,
  category: LeagueCategory
): ProjectionReason {
  const makeup = category.makeup;
  const attempts = makeup.kind === "ratio" ? projection.stats[makeup.bottomStatId] : undefined;
  return attempts === 0 ? "no-projected-attempts" : "category-not-projected";
}

/** A projection's stats in each of the league's categories; a category the file doesn't cover is `category-not-projected`, a ratio with no projected attempts `no-projected-attempts`. */
export function projectedLine(
  projection: DailyProjection,
  categories: readonly LeagueCategory[]
): Record<string, ProjectedValue> {
  const line = projectionLine(projection);
  return Object.fromEntries(
    categories.map((category) => {
      const entry = categoryEntry(line, category);
      if (entry.kind !== "value" || entry.value === null) {
        return [category.statId, missingProjection(missingRatioReason(projection, category))];
      }
      const parts = entry.parts
        ? { numerator: entry.parts.top, denominator: entry.parts.bottom }
        : {};
      return [category.statId, { value: entry.value, ...parts }];
    })
  );
}

/** A category's value from summed stats, with a ratio's two parts; null when it can't be built. */
export function totalsValue(totals: StatTotals, category: LeagueCategory): ProjectedValue {
  const value = categoryTotal(totals, category);
  const makeup = category.makeup;
  const parts =
    makeup.kind === "ratio"
      ? {
          numerator: totals[makeup.topStatId] ?? undefined,
          denominator: totals[makeup.bottomStatId] ?? undefined,
        }
      : {};
  return value === null ? missingProjection("unavailable") : { value, ...parts };
}

/** How a player was found in the file, for the agent; null when no game made it matter. */
export function matchOut(entry: ProjectedPlayer, hasGame: boolean) {
  const { match } = entry;
  if (match.status !== "unmatched") {
    return { status: match.status, basketballMonsterName: match.projection.name };
  }
  if (!hasGame) {
    return null;
  }
  return {
    status: "unmatched" as const,
    candidates: match.candidates.map((row) => ({
      name: row.name,
      nbaTeam: row.nbaTeam,
      positions: row.positions,
    })),
  };
}

/**
 * Whether the player's team plays today: Yahoo's schedule when the game logs
 * have the player (null is no game), else whether the file lists the team.
 */
export function playsToday(entry: ProjectedPlayer, game: NbaGame | null | undefined): boolean {
  return game === undefined ? entry.teamInFile : game !== null;
}

/** Why a player with a game today has no projection. */
export function unprojectedReason(entry: ProjectedPlayer): ProjectionReason {
  const { match } = entry;
  return match.status === "unmatched" && match.candidates.length > 0
    ? "unmatched"
    : "not-in-basketball-monster";
}

/** Tonight's projection for a player, or why there is none. */
export function tonightOut(
  entry: ProjectedPlayer,
  game: NbaGame | null | undefined,
  categories: readonly LeagueCategory[]
) {
  if (!playsToday(entry, game)) {
    return missingProjection("no-game-tonight");
  }
  const { match } = entry;
  if (match.status === "unmatched") {
    return missingProjection(unprojectedReason(entry));
  }
  const projection = match.projection;
  return {
    plays: projection.minutes > 0,
    minutes: projection.minutes,
    opponent: projection.opponent,
    injury: projection.injury,
    game: game ? { opponent: game.opponent, home: game.isHome, ...gameOut(game.state) } : null,
    stats: projectedLine(projection, categories),
  };
}
