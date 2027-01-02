/**
 * Turns the owner's saved Basketball Monster files and Yahoo's game logs into
 * the games the accuracy view of `get_projection_history` judges (FAN-196): which saved file was
 * the prediction for each finished game, and what it said about the player.
 */
import type { GameLogsResponse } from "../../shared/api/daily-stats";
import {
  addDays,
  baselinesBefore,
  type GamePrediction,
  type JudgedGame,
  type PeriodTotals,
  type TeamGameDates,
} from "../../shared/domain";
import { projectionMatcher, type ProjectionMatch } from "../services/projections-service";
import type {
  HistoryRange,
  ProjectionSnapshotRecord,
  SkippedSnapshotRecord,
  SupabaseProjectionHistory,
} from "../storage/projection-history";

/** Which saved file is a game's prediction: the last one before tip-off, or the slate's first. */
export type SnapshotChoice = "lastBeforeTipOff" | "firstOfSlate";

/** Reads of at most 200 snapshots; 5 cover a month of a file that changes 30 times a day. */
const MAX_SNAPSHOT_READS = 5;

const HOUR_MS = 60 * 60 * 1000;

/** A player whose games are judged: who they are, their game log and Yahoo's season totals now. */
export interface JudgedPlayer {
  readonly playerKey: string;
  readonly name: string;
  readonly nbaTeam: string;
  readonly games: GameLogsResponse["players"][number]["games"];
  /** Null when Yahoo sent no season totals for the player. */
  readonly seasonNow: PeriodTotals | null;
}

/** The snapshots read, the stored rows skipped, and whether the reads stopped early. */
export interface SnapshotsRead {
  readonly snapshots: readonly ProjectionSnapshotRecord[];
  readonly skipped: readonly SkippedSnapshotRecord[];
  readonly complete: boolean;
}

/**
 * The fetch times whose files can be for slates `from` to `to`: a slate's
 * file appears the evening before at the earliest (noon UTC the day before is
 * early morning in US Eastern), and every game of `to` tips off before noon
 * UTC the next day. Covers `to − from + 2` days.
 */
export function fetchRange(from: string, to: string): HistoryRange {
  return {
    from: new Date(Date.parse(`${addDays(from, -1)}T00:00:00Z`) + 12 * HOUR_MS),
    to: new Date(Date.parse(`${addDays(to, 1)}T00:00:00Z`) + 12 * HOUR_MS),
  };
}

/** Every snapshot fetched in the range, oldest first, reading again after each full page. */
export async function readSnapshotsIn(
  history: Pick<SupabaseProjectionHistory, "readSnapshots">,
  range: HistoryRange,
  schedule: readonly TeamGameDates[]
): Promise<SnapshotsRead> {
  const snapshots: ProjectionSnapshotRecord[] = [];
  const skipped: SkippedSnapshotRecord[] = [];
  let from = range.from;
  for (let read = 0; read < MAX_SNAPSHOT_READS; read += 1) {
    const page = await history.readSnapshots({ from, to: range.to }, schedule);
    snapshots.push(...page.items);
    skipped.push(...page.skipped);
    // The cursor follows rows read, not rows kept: a full page of skipped
    // rows is not the end of the range (FAN-262).
    if (!page.limitReached) {
      return { snapshots, skipped, complete: true };
    }
    if (page.lastReadAt === null) {
      return { snapshots, skipped, complete: false };
    }
    from = new Date(Date.parse(page.lastReadAt) + 1);
    if (from >= range.to) {
      return { snapshots, skipped, complete: true };
    }
  }
  return { snapshots, skipped, complete: false };
}

/** Each NBA team's games once, from the players' logs, for dating the snapshots' slates. */
export function scheduleFrom(players: readonly JudgedPlayer[]): TeamGameDates[] {
  const byTeam = new Map<string, TeamGameDates>();
  for (const { nbaTeam, games } of players) {
    if (!byTeam.has(nbaTeam)) {
      byTeam.set(nbaTeam, {
        nbaTeam,
        games: games.map(({ date, opponent }) => ({ date, opponent })),
      });
    }
  }
  return [...byTeam.values()];
}

/** The snapshots of each dated slate, oldest first; files whose slate couldn't be dated are left out. */
function bySlate(snapshots: readonly ProjectionSnapshotRecord[]) {
  const slates = new Map<string, ProjectionSnapshotRecord[]>();
  for (const snapshot of snapshots) {
    if (snapshot.slate.date !== null) {
      slates.set(snapshot.slate.date, [...(slates.get(snapshot.slate.date) ?? []), snapshot]);
    }
  }
  for (const list of slates.values()) {
    list.sort((a, b) => a.fetchedAt.localeCompare(b.fetchedAt));
  }
  return slates;
}

/** The file that predicted a game tipping off at `tipOff`, by the chosen rule; null when none came before it. */
function chosenSnapshot(
  slate: readonly ProjectionSnapshotRecord[],
  tipOff: string,
  choice: SnapshotChoice
): ProjectionSnapshotRecord | null {
  const before = slate.filter((snapshot) => snapshot.fetchedAt < tipOff);
  return (choice === "firstOfSlate" ? before[0] : before.at(-1)) ?? null;
}

function predictionOf(match: ProjectionMatch): GamePrediction {
  if (match.status === "unmatched") {
    const reason = match.candidates.length > 0 ? "unmatched" : "not-in-basketball-monster";
    return { kind: "unprojected", reason };
  }
  const { minutes, injury, stats } = match.projection;
  return minutes > 0
    ? { kind: "projected", line: { minutes, injury, stats } }
    : { kind: "unprojected", reason: "zero-minutes" };
}

/**
 * The finished games from `from` to `to` of every player, each with its
 * prediction from the chosen file and the baselines before it.
 */
export function judgedGames(
  players: readonly JudgedPlayer[],
  snapshots: readonly ProjectionSnapshotRecord[],
  { from, to, choice }: { from: string; to: string; choice: SnapshotChoice }
): JudgedGame[] {
  const slates = bySlate(snapshots);
  const matchers = new Map<string, ReturnType<typeof projectionMatcher>>();
  const matcherFor = (snapshot: ProjectionSnapshotRecord) => {
    const known = matchers.get(snapshot.id);
    if (known !== undefined) {
      return known;
    }
    const matcher = projectionMatcher(snapshot.projections);
    matchers.set(snapshot.id, matcher);
    return matcher;
  };
  return players.flatMap((player) =>
    player.games
      .filter((game) => game.state.kind === "final" && from <= game.date && game.date <= to)
      .map((game) => {
        const snapshot = chosenSnapshot(slates.get(game.date) ?? [], game.state.tipOff, choice);
        return {
          playerKey: player.playerKey,
          date: game.date,
          prediction:
            snapshot === null
              ? { kind: "no-snapshot" as const }
              : predictionOf(matcherFor(snapshot)(player)),
          actual: game.line,
          baselines: baselinesBefore(player.games, player.seasonNow, game.date),
        };
      })
  );
}
