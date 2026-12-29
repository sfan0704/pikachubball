/**
 * What changed between two versions of the owner's Basketball Monster daily
 * file, player by player. Players are matched by Basketball Monster's own id,
 * never by name, so a renamed or traded player is still the same player. A
 * stat one version projects and the other doesn't is a move to or from null,
 * never to or from 0.
 */

/** One row of the daily file, as far as a comparison needs it. */
export interface ProjectionRow {
  /** Basketball Monster's own player id. */
  readonly bbmId: string;
  readonly name: string;
  readonly nbaTeam: string;
  /** The opponent as the file writes it (`@BOS` away, `BOS` home). */
  readonly opponent: string;
  readonly injury: string | null;
  /** Projected stats keyed by Yahoo stat id; a stat the file doesn't project is absent. */
  readonly stats: Readonly<Record<string, number>>;
}

/** Who a player is, for listing. */
export interface ProjectionPlayer {
  readonly bbmId: string;
  readonly name: string;
  readonly nbaTeam: string;
}

/** A value before and after; null where that version had none. */
export interface Move<Value> {
  readonly from: Value;
  readonly to: Value;
}

/** One player whose line changed: only the parts that changed are present. */
export interface PlayerChange extends ProjectionPlayer {
  readonly injury?: Move<string | null>;
  readonly opponent?: Move<string>;
  /** Each changed stat by Yahoo stat id. */
  readonly stats: Readonly<Record<string, Move<number | null>>>;
}

/** Players who joined, left or changed between two versions of the file. */
export interface ProjectionDiff {
  readonly added: readonly ProjectionPlayer[];
  readonly removed: readonly ProjectionPlayer[];
  readonly changed: readonly PlayerChange[];
}

/** One player's move in one stat, for the biggest movers. */
export interface StatMover extends ProjectionPlayer {
  readonly from: number;
  readonly to: number;
}

function playerOf({ bbmId, name, nbaTeam }: ProjectionRow): ProjectionPlayer {
  return { bbmId, name, nbaTeam };
}

/**
 * Rows keyed by id. The file should list a player once; if it ever lists one
 * twice, the second row is compared with the other version's second row
 * rather than silently dropped.
 */
function byId(rows: readonly ProjectionRow[]): Map<string, ProjectionRow> {
  const keyed = new Map<string, ProjectionRow>();
  for (const row of rows) {
    let key = row.bbmId;
    for (let occurrence = 2; keyed.has(key); occurrence += 1) {
      key = `${row.bbmId}#${occurrence}`;
    }
    keyed.set(key, row);
  }
  return keyed;
}

function statMoves(
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>
): Record<string, Move<number | null>> {
  const moves: Record<string, Move<number | null>> = {};
  for (const statId of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const from = before[statId] ?? null;
    const to = after[statId] ?? null;
    if (from !== to) {
      moves[statId] = { from, to };
    }
  }
  return moves;
}

/** The parts of one player's line that differ, or null when nothing does. */
function playerChange(before: ProjectionRow, after: ProjectionRow): PlayerChange | null {
  const stats = statMoves(before.stats, after.stats);
  const injuryMoved = before.injury !== after.injury;
  const opponentMoved = before.opponent !== after.opponent;
  if (!injuryMoved && !opponentMoved && Object.keys(stats).length === 0) {
    return null;
  }
  return {
    ...playerOf(after),
    ...(injuryMoved ? { injury: { from: before.injury, to: after.injury } } : {}),
    ...(opponentMoved ? { opponent: { from: before.opponent, to: after.opponent } } : {}),
    stats,
  };
}

/** What changed from `previous` to `next`, each list in the order of the file it comes from. */
export function diffProjections(
  previous: readonly ProjectionRow[],
  next: readonly ProjectionRow[]
): ProjectionDiff {
  const before = byId(previous);
  const after = byId(next);
  const changed: PlayerChange[] = [];
  for (const [key, row] of after) {
    const earlier = before.get(key);
    const change = earlier === undefined ? null : playerChange(earlier, row);
    if (change !== null) {
      changed.push(change);
    }
  }
  return {
    added: [...after].filter(([key]) => !before.has(key)).map(([, row]) => playerOf(row)),
    removed: [...before].filter(([key]) => !after.has(key)).map(([, row]) => playerOf(row)),
    changed,
  };
}

/**
 * The `perStat` largest moves in each stat, largest first (ties by name).
 * Only moves between two projected values count: a stat appearing or
 * disappearing has no size.
 */
export function biggestMovers(
  changed: readonly PlayerChange[],
  perStat: number
): Record<string, StatMover[]> {
  const byStat = new Map<string, StatMover[]>();
  for (const change of changed) {
    for (const [statId, { from, to }] of Object.entries(change.stats)) {
      if (from !== null && to !== null) {
        const movers = byStat.get(statId) ?? [];
        movers.push({ bbmId: change.bbmId, name: change.name, nbaTeam: change.nbaTeam, from, to });
        byStat.set(statId, movers);
      }
    }
  }
  const size = (mover: StatMover) => Math.abs(mover.to - mover.from);
  return Object.fromEntries(
    [...byStat]
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([statId, movers]) => [
        statId,
        movers.sort((a, b) => size(b) - size(a) || a.name.localeCompare(b.name)).slice(0, perStat),
      ])
  );
}

/** Every NBA team the diff touches: the teams of players added, removed or changed. */
export function teamsTouched(diff: ProjectionDiff): Set<string> {
  return new Set([...diff.added, ...diff.removed, ...diff.changed].map((player) => player.nbaTeam));
}

/** Yahoo's stat id for minutes: a minutes move is news, not a team-wide shift. */
const MINUTES_STAT_ID = "2";

/** How many players' minutes, injury status or opponent moved, and how many joined or left. */
export interface DiffNews {
  readonly minutes: number;
  readonly injuries: number;
  readonly opponents: number;
  readonly added: number;
  readonly removed: number;
}

/**
 * What kind of update a diff is: `news` when anyone's minutes, injury status
 * or opponent moved or someone joined or left; `shift` when only other stats
 * moved (the file's team-wide 2–3% swings); `none` when nothing the file is
 * read for changed.
 */
export type DiffLabel = "news" | "shift" | "none";

/** Whether this player's own line carries news: minutes, injury status or opponent. */
export function hasPlayerNews(change: PlayerChange): boolean {
  return (
    change.injury !== undefined ||
    change.opponent !== undefined ||
    change.stats[MINUTES_STAT_ID] !== undefined
  );
}

/** The news in a diff, counted. */
export function diffNews(diff: ProjectionDiff): DiffNews {
  const count = (test: (change: PlayerChange) => boolean) => diff.changed.filter(test).length;
  return {
    minutes: count((change) => change.stats[MINUTES_STAT_ID] !== undefined),
    injuries: count((change) => change.injury !== undefined),
    opponents: count((change) => change.opponent !== undefined),
    added: diff.added.length,
    removed: diff.removed.length,
  };
}

/** Labels a diff as news, a shift in other stats only, or none. */
export function diffLabel(diff: ProjectionDiff): DiffLabel {
  const news = diffNews(diff);
  if (news.minutes + news.injuries + news.opponents + news.added + news.removed > 0) {
    return "news";
  }
  return diff.changed.length > 0 ? "shift" : "none";
}
