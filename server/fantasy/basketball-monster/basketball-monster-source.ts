/** One player's projection for today's game, as Basketball Monster's daily file has it. */
export interface DailyProjection {
  /** Basketball Monster's own player id; not a Yahoo id. */
  readonly bbmId: string;
  readonly name: string;
  /** NBA team in Yahoo's spelling (BKN, GSW, PHX…). */
  readonly nbaTeam: string;
  readonly positions: readonly string[];
  /** Today's opponent as the file writes it. */
  readonly opponent: string;
  readonly minutes: number;
  /** The file's injury status (Questionable, Out…); null when it has none. */
  readonly injury: string | null;
  /**
   * Projected stats keyed by Yahoo stat id: makes and attempts separately, so
   * percentages come from sums. Stats the file doesn't project are absent.
   */
  readonly stats: Readonly<Record<string, number>>;
}

/** Basketball Monster's daily projections, read just now. */
export interface DailyProjections {
  /** When the file was read (ISO 8601, UTC). */
  readonly fetchedAt: string;
  readonly players: readonly DailyProjection[];
}

/**
 * The only way the app reads Basketball Monster: one fetch of the owner's
 * daily projections file per call, returned parsed. Fails with
 * PROJECTIONS_LINK_REJECTED, PROJECTIONS_UNAVAILABLE or PROJECTIONS_FORMAT_CHANGED.
 */
export interface BasketballMonsterSource {
  getDailyProjections(): Promise<DailyProjections>;
}
