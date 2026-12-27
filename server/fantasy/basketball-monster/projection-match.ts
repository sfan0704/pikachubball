import { familyNameOf, normalizeNbaTeam, normalizePlayerName } from "../../../shared/domain";
import type { DailyProjection } from "./basketball-monster-source";

/** A Yahoo player to find in the projections. */
export interface AskedPlayer {
  readonly playerKey: string;
  readonly name: string;
  readonly nbaTeam: string;
}

/** The most rows offered when a player can't be matched. */
export const MAX_CANDIDATES = 3;

/** How a Yahoo player was found among the projections, or why not. */
export type ProjectionMatch =
  | { readonly status: "matched" | "override"; readonly projection: DailyProjection }
  | {
      readonly status: "unmatched";
      /** Rows that might be the player (same name on several teams, or same family name); none when nothing is close. */
      readonly candidates: readonly DailyProjection[];
    };

/** The Yahoo player id in a player key, such as `6583` in `466.p.6583`. */
function playerIdOf(playerKey: string): string {
  return playerKey.slice(playerKey.lastIndexOf(".") + 1);
}

/** The projections indexed by normalized name, built once per call. */
export class ProjectionIndex {
  private readonly byName = new Map<string, DailyProjection[]>();

  constructor(
    private readonly projections: readonly DailyProjection[],
    private readonly overrides: Readonly<Record<string, string>>
  ) {
    for (const projection of projections) {
      const name = normalizePlayerName(projection.name);
      this.byName.set(name, [...(this.byName.get(name) ?? []), projection]);
    }
  }

  /**
   * Finds one Yahoo player: an override names the row outright; otherwise the
   * same normalized name on the same NBA team, then the same name on any team
   * if only one row has it (a player traded since one source updated).
   */
  match(player: AskedPlayer): ProjectionMatch {
    const override = this.overrides[playerIdOf(player.playerKey)];
    if (override !== undefined) {
      const rows = this.byName.get(normalizePlayerName(override)) ?? [];
      if (rows.length === 1 && rows[0] !== undefined) {
        return { status: "override", projection: rows[0] };
      }
    }
    const sameName = this.byName.get(normalizePlayerName(player.name)) ?? [];
    const team = normalizeNbaTeam(player.nbaTeam);
    const sameTeam = sameName.filter((row) => row.nbaTeam === team);
    const only = sameTeam.length === 1 ? sameTeam[0] : sameName.length === 1 ? sameName[0] : null;
    if (only) {
      return { status: "matched", projection: only };
    }
    return { status: "unmatched", candidates: this.candidates(player, sameName) };
  }

  /** Whether the file projects anyone on this NBA team, which it does only for teams playing today. */
  hasTeam(nbaTeam: string): boolean {
    const team = normalizeNbaTeam(nbaTeam);
    return this.projections.some((row) => row.nbaTeam === team);
  }

  private candidates(player: AskedPlayer, sameName: readonly DailyProjection[]) {
    if (sameName.length > 0) {
      return sameName.slice(0, MAX_CANDIDATES);
    }
    const family = familyNameOf(player.name);
    const team = normalizeNbaTeam(player.nbaTeam);
    return this.projections
      .filter((row) => familyNameOf(row.name) === family)
      .sort((a, b) => Number(b.nbaTeam === team) - Number(a.nbaTeam === team))
      .slice(0, MAX_CANDIDATES);
  }
}
