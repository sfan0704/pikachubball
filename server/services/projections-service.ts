import type {
  BasketballMonsterSource,
  DailyProjection,
} from "../fantasy/basketball-monster/basketball-monster-source";
import { NAME_OVERRIDES } from "../fantasy/basketball-monster/name-overrides";
import {
  ProjectionIndex,
  type AskedPlayer,
  type ProjectionMatch,
} from "../fantasy/basketball-monster/projection-match";

export type { AskedPlayer, ProjectionMatch };
export type {
  BasketballMonsterSource,
  DailyProjection,
} from "../fantasy/basketball-monster/basketball-monster-source";

/** One asked player and what today's projections say about them. */
export interface ProjectedPlayer {
  readonly player: AskedPlayer;
  readonly match: ProjectionMatch;
  /** Whether the file projects anyone on the player's NBA team; it lists only teams playing today. */
  readonly teamInFile: boolean;
}

/** Today's projections for the asked players, and when the file was read. */
export interface PlayersProjections {
  readonly fetchedAt: string;
  readonly players: readonly ProjectedPlayer[];
}

/**
 * Reads Basketball Monster's daily file once and finds each asked player in
 * it. Only the asked players come back; the rest of the file is dropped.
 */
export async function projectPlayers(
  source: BasketballMonsterSource,
  players: readonly AskedPlayer[],
  overrides: Readonly<Record<string, string>> = NAME_OVERRIDES
): Promise<PlayersProjections> {
  const daily = await source.getDailyProjections();
  const index = new ProjectionIndex(daily.players, overrides);
  return {
    fetchedAt: daily.fetchedAt,
    players: players.map((player) => ({
      player,
      match: index.match(player),
      teamInFile: index.hasTeam(player.nbaTeam),
    })),
  };
}

/**
 * Finds players in one saved projections file; the index is built once, so
 * a report can match every rostered player against the same file cheaply.
 */
export function projectionMatcher(
  projections: readonly DailyProjection[],
  overrides: Readonly<Record<string, string>> = NAME_OVERRIDES
): (player: AskedPlayer) => ProjectionMatch {
  const index = new ProjectionIndex(projections, overrides);
  return (player) => index.match(player);
}
