/**
 * When the owner's Basketball Monster file changed, from the record of checks
 * and saved versions (FAN-192). A change can only be seen at a check, so each
 * one is placed in a window: from the last check that read the file before
 * it to the check that saw it. The precision is the check interval.
 */
import { nbaDateOf } from "./nba-date";
import {
  diffProjections,
  teamsTouched,
  type ProjectionDiff,
  type ProjectionRow,
} from "./projection-diff";

/** What one check of the file found. */
export type CheckOutcome =
  "saved" | "unchanged" | "link_rejected" | "unavailable" | "format_rejected";

/** One recorded check. */
export interface TimelineCheck {
  /** ISO 8601. */
  readonly checkedAt: string;
  readonly outcome: CheckOutcome;
  readonly snapshotId: string | null;
}

/** One saved version that couldn't be read back, so its contents are unknown (FAN-262). */
export interface SkippedTimelineSnapshot {
  readonly id: string | null;
  /** ISO 8601; null when even that couldn't be read. */
  readonly fetchedAt: string | null;
}

/** One saved version of the file, with the slate its games are for (null when it couldn't be dated). */
export interface TimelineSnapshot {
  readonly id: string;
  /** ISO 8601. */
  readonly fetchedAt: string;
  readonly slate: string | null;
  readonly rows: readonly ProjectionRow[];
}

/**
 * `update`: the same slate's lines moved. `new-slate`: the file moved to
 * another night's games. `undated`: one of the two versions couldn't be dated,
 * so it isn't known which. `first-seen`: no earlier version to compare with.
 */
export type ChangeKind = "update" | "new-slate" | "undated" | "first-seen";

/** One change of the file. */
export interface ProjectionChange {
  readonly kind: ChangeKind;
  /** When the check that saw it ran (ISO 8601). */
  readonly seenAt: string;
  /** When the last check before it read the file; null when no earlier check is known. */
  readonly windowStart: string | null;
  readonly slate: string | null;
  readonly previousSlate: string | null;
  /** Null for `first-seen`. */
  readonly diff: ProjectionDiff | null;
  /** How many rows the new version has. */
  readonly rows: number;
  /** NBA teams whose lines this change set or moved: every team in the file for `new-slate` and `first-seen`. */
  readonly teams: ReadonlySet<string>;
}

/** A check that failed, or a stretch with no check for longer than expected. */
export type CheckGap =
  | { readonly kind: "failed"; readonly at: string; readonly outcome: CheckOutcome }
  | {
      readonly kind: "missing";
      readonly from: string;
      readonly to: string;
      readonly minutes: number;
    };

/** One NBA game of a slate. */
export interface SlateGame {
  readonly date: string;
  readonly home: string;
  readonly away: string;
  /** ISO 8601. */
  readonly tipOff: string;
}

/** How close to a game's tip-off the file last changed for its teams. */
export interface GameTiming extends SlateGame {
  /** The last change before tip-off that set or moved either team's lines; null when none was seen. */
  readonly lastChange: { readonly seenAt: string; readonly windowStart: string | null } | null;
  /** Whole minutes from that change's check to tip-off. */
  readonly minutesBeforeTipOff: number | null;
  /** Changes for either team seen after tip-off (late scratches, live updates). */
  readonly changesAfterTipOff: number;
}

const MINUTE_MS = 60_000;

/** Outcomes where the file was read, so a change before them would have been seen. */
function readTheFile(outcome: CheckOutcome): boolean {
  return outcome === "saved" || outcome === "unchanged";
}

function kindOf(previous: TimelineSnapshot | null, next: TimelineSnapshot): ChangeKind {
  if (previous === null) {
    return "first-seen";
  }
  if (previous.slate === null || next.slate === null) {
    return "undated";
  }
  return previous.slate === next.slate ? "update" : "new-slate";
}

/** The time of the check that saved a version, or the version's own fetch time when that check isn't in the record. */
function seenAtOf(snapshot: TimelineSnapshot, checks: readonly TimelineCheck[]): string {
  const saving = checks.find(
    (check) => check.outcome === "saved" && check.snapshotId === snapshot.id
  );
  return saving?.checkedAt ?? snapshot.fetchedAt;
}

/** When an unreadable version was saved: its fetch time or its saving check, whichever is known first. */
function skippedAtOf(
  skipped: SkippedTimelineSnapshot,
  checks: readonly TimelineCheck[]
): number | null {
  const times = [
    skipped.fetchedAt === null ? null : Date.parse(skipped.fetchedAt),
    skipped.id === null
      ? null
      : Date.parse(
          checks.find((check) => check.outcome === "saved" && check.snapshotId === skipped.id)
            ?.checkedAt ?? ""
        ),
  ].filter((time): time is number => time !== null && !Number.isNaN(time));
  return times.length === 0 ? null : Math.min(...times);
}

function windowStartOf(
  seenAt: string,
  previous: TimelineSnapshot | null,
  checks: readonly TimelineCheck[],
  skipped: readonly SkippedTimelineSnapshot[]
): string | null {
  const seen = Date.parse(seenAt);
  // A version saved between the previous readable one and this one that
  // couldn't be read back (FAN-262) may already have carried part of this
  // change, and the checks that saved or re-confirmed it prove nothing about
  // its contents. The window then starts at the last check before the first
  // such version, not at the last check before this one.
  const after = previous === null ? Number.NEGATIVE_INFINITY : Date.parse(previous.fetchedAt);
  const unreadable = skipped
    .map((row) => skippedAtOf(row, checks))
    .filter((time): time is number => time !== null && time > after && time < seen);
  const cutoff = unreadable.length === 0 ? seen : Math.min(...unreadable);
  const earlier = checks.filter(
    (check) => readTheFile(check.outcome) && Date.parse(check.checkedAt) < cutoff
  );
  return earlier.at(-1)?.checkedAt ?? null;
}

/**
 * Every change among `snapshots` (oldest first), each compared with the
 * version before it; `baseline` is the last version saved before them, if
 * any. `checks` (oldest first) should reach back before the first snapshot so
 * its window has a start. `skipped` names saved versions that couldn't be
 * read back; one between two readable versions widens the next window to
 * before it, since part of the change may have arrived with it.
 */
export function projectionChanges(
  checks: readonly TimelineCheck[],
  snapshots: readonly TimelineSnapshot[],
  baseline: TimelineSnapshot | null,
  skipped: readonly SkippedTimelineSnapshot[] = []
): ProjectionChange[] {
  let previous = baseline;
  return snapshots.map((snapshot) => {
    const kind = kindOf(previous, snapshot);
    const diff = previous === null ? null : diffProjections(previous.rows, snapshot.rows);
    const seenAt = seenAtOf(snapshot, checks);
    const change: ProjectionChange = {
      kind,
      seenAt,
      windowStart: windowStartOf(seenAt, previous, checks, skipped),
      slate: snapshot.slate,
      previousSlate: previous?.slate ?? null,
      diff,
      rows: snapshot.rows.length,
      teams:
        kind === "update" && diff !== null
          ? teamsTouched(diff)
          : new Set(snapshot.rows.map((row) => row.nbaTeam)),
    };
    previous = snapshot;
    return change;
  });
}

/**
 * The failed checks from `start` to `end` (epoch ms), and every stretch in it
 * longer than `maxIntervalMs` with no check at all. `checks` (oldest first)
 * may start before `start`: the last earlier one opens the first stretch.
 */
export function checkGaps(
  checks: readonly TimelineCheck[],
  { start, end }: { readonly start: number; readonly end: number },
  maxIntervalMs: number
): CheckGap[] {
  const times = checks.map((check) => Date.parse(check.checkedAt));
  const before = times.filter((time) => time < start).at(-1) ?? start;
  const inRange = checks.filter(
    (_, index) => (times[index] ?? 0) >= start && (times[index] ?? 0) < end
  );
  const gaps: CheckGap[] = [];
  let last = before;
  for (const check of inRange) {
    const time = Date.parse(check.checkedAt);
    if (time - last > maxIntervalMs) {
      gaps.push(missing(last, time));
    }
    if (!readTheFile(check.outcome)) {
      gaps.push({ kind: "failed", at: check.checkedAt, outcome: check.outcome });
    }
    last = time;
  }
  if (end - last > maxIntervalMs) {
    gaps.push(missing(last, end));
  }
  return gaps;
}

function missing(from: number, to: number): CheckGap {
  return {
    kind: "missing",
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    minutes: Math.round((to - from) / MINUTE_MS),
  };
}

/** For each game, the last change of its slate that touched either team before tip-off, and how many came after. */
export function tipOffTimings(
  changes: readonly ProjectionChange[],
  games: readonly SlateGame[]
): GameTiming[] {
  return games.map((game) => {
    const tipOff = Date.parse(game.tipOff);
    const forGame = changes.filter(
      (change) =>
        change.slate === game.date && (change.teams.has(game.home) || change.teams.has(game.away))
    );
    const before = forGame.filter((change) => Date.parse(change.seenAt) <= tipOff).at(-1);
    return {
      ...game,
      lastChange:
        before === undefined ? null : { seenAt: before.seenAt, windowStart: before.windowStart },
      minutesBeforeTipOff:
        before === undefined ? null : Math.floor((tipOff - Date.parse(before.seenAt)) / MINUTE_MS),
      changesAfterTipOff: forGame.filter((change) => Date.parse(change.seenAt) > tipOff).length,
    };
  });
}

/** The US Eastern date a moment (ISO 8601) falls on, which the report groups days by. */
export function easternDayOf(time: string): string {
  return nbaDateOf(Date.parse(time));
}
