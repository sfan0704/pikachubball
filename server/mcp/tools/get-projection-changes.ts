import { dateSchema, leagueKeySchema } from "../../../shared/api/daily-stats-values";
import { ValidationError } from "../../../shared/api/errors";
import {
  addDays,
  biggestMovers,
  checkGaps,
  datesFrom,
  daysBetween,
  easternDayOf,
  easternStartOf,
  easternTimeOf,
  projectionChanges,
  tipOffTimings,
  type CheckGap,
  type GameTiming,
  type Move,
  type PlayerChange,
  type ProjectionChange,
  type ProjectionPlayer,
  type TimelineCheck,
  type TimelineSnapshot,
} from "../../../shared/domain";
import { MAX_HISTORY_DAYS, type ProjectionSnapshotRecord } from "../../storage/projection-history";
import { requireAgentLeague } from "../agent-access";
import { defineTool, type ToolContext } from "../agent-tool";
import { PROJECTION_SOURCE } from "../projection-values";
import { withSource } from "../tool-values";
import { readAllChecks, readAllSnapshots, slateSchedule } from "./projection-history-reads";

/** The most days one call covers: with the day before it, a read stays within the history's 31 days. */
export const MAX_CHANGE_DAYS = 30;

/** Days covered when `from` is left out. */
const DEFAULT_DAYS = 7;

/** A stretch longer than this with no check is listed as missing: the agent checks every 30 minutes. */
export const MAX_CHECK_INTERVAL_MINUTES = 40;

/** Biggest movers listed per stat for each update. */
const MOVERS_PER_STAT = 3;

const MINUTE_MS = 60_000;

const DAY_MS = 24 * 60 * MINUTE_MS;

/** Short names for the Yahoo stat ids the daily file projects. */
const STAT_NAMES: Readonly<Record<string, string>> = {
  "2": "MIN",
  "3": "FGA",
  "4": "FGM",
  "6": "FTA",
  "7": "FTM",
  "10": "3PTM",
  "12": "PTS",
  "15": "REB",
  "16": "AST",
  "17": "ST",
  "18": "BLK",
  "19": "TO",
  "27": "DD",
  "28": "TD",
};

function statName(statId: string): string {
  return STAT_NAMES[statId] ?? `stat ${statId}`;
}

function eastern(time: string): string {
  return easternTimeOf(Date.parse(time));
}

function easternOrNull(time: string | null): string | null {
  return time === null ? null : eastern(time);
}

function named({ name, nbaTeam }: ProjectionPlayer) {
  return { name, nbaTeam };
}

function statsOut(stats: PlayerChange["stats"]): Record<string, Move<number | null>> {
  return Object.fromEntries(Object.entries(stats).map(([id, move]) => [statName(id), move]));
}

function playerOut(change: PlayerChange) {
  return {
    ...named(change),
    ...(change.injury === undefined ? {} : { injury: change.injury }),
    ...(change.opponent === undefined ? {} : { opponent: change.opponent }),
    stats: statsOut(change.stats),
  };
}

/** One change: its window in US Eastern time, and for a same-slate update, who moved and by how much. */
function changeOut(change: ProjectionChange) {
  const window = {
    from: easternOrNull(change.windowStart),
    to: eastern(change.seenAt),
    minutes:
      change.windowStart === null
        ? null
        : Math.round((Date.parse(change.seenAt) - Date.parse(change.windowStart)) / MINUTE_MS),
  };
  const head = { kind: change.kind, window, slate: change.slate };
  const { diff } = change;
  if (diff === null || change.kind === "new-slate" || change.kind === "first-seen") {
    return { ...head, previousSlate: change.previousSlate, rows: change.rows };
  }
  return {
    ...head,
    ...(change.kind === "undated" ? { previousSlate: change.previousSlate } : {}),
    playersChanged: diff.changed.length,
    added: diff.added.map(named),
    removed: diff.removed.map(named),
    players: diff.changed.map(playerOut),
    biggestMovers: Object.fromEntries(
      Object.entries(biggestMovers(diff.changed, MOVERS_PER_STAT)).map(([id, movers]) => [
        statName(id),
        movers.map(({ name, nbaTeam, from, to }) => ({ name, nbaTeam, from, to })),
      ])
    ),
  };
}

function gapOut(gap: CheckGap) {
  return gap.kind === "failed"
    ? { kind: gap.kind, at: eastern(gap.at), outcome: gap.outcome }
    : { kind: gap.kind, from: eastern(gap.from), to: eastern(gap.to), minutes: gap.minutes };
}

function gameOut(timing: GameTiming) {
  return {
    game: `${timing.away} @ ${timing.home}`,
    tipOff: eastern(timing.tipOff),
    lastChange:
      timing.lastChange === null
        ? null
        : {
            from: easternOrNull(timing.lastChange.windowStart),
            to: eastern(timing.lastChange.seenAt),
          },
    minutesBeforeTipOff: timing.minutesBeforeTipOff,
    changesAfterTipOff: timing.changesAfterTipOff,
  };
}

function countOutcomes(checks: readonly TimelineCheck[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { outcome } of checks) {
    counts[outcome] = (counts[outcome] ?? 0) + 1;
  }
  return counts;
}

/** Everything the report is built from, already read. */
interface ChangeHistory {
  readonly checks: readonly TimelineCheck[];
  readonly changes: readonly ProjectionChange[];
  readonly timings: readonly GameTiming[];
  readonly now: number;
}

/** One US Eastern day: its checks, the changes seen in it, the slate switches, gaps, and each of its games' timing. */
function dayOut(date: string, history: ChangeHistory) {
  const end = Math.min(easternStartOf(addDays(date, 1)), history.now);
  const checks = history.checks.filter((check) => easternDayOf(check.checkedAt) === date);
  const changes = history.changes.filter((change) => easternDayOf(change.seenAt) === date);
  return {
    date,
    checks: { total: checks.length, byOutcome: countOutcomes(checks) },
    updates: changes.filter((change) => change.kind !== "new-slate").length,
    slateSwitches: changes
      .filter((change) => change.kind === "new-slate")
      .map((change) => ({
        from: change.previousSlate,
        to: change.slate,
        window: { from: easternOrNull(change.windowStart), to: eastern(change.seenAt) },
      })),
    gaps: checkGaps(
      history.checks,
      { start: easternStartOf(date), end },
      MAX_CHECK_INTERVAL_MINUTES * MINUTE_MS
    ).map(gapOut),
    games: history.timings.filter((timing) => timing.date === date).map(gameOut),
    changes: changes.map(changeOut),
  };
}

function timelineSnapshot(snapshot: ProjectionSnapshotRecord): TimelineSnapshot {
  return {
    id: snapshot.id,
    fetchedAt: snapshot.fetchedAt,
    slate: snapshot.slate.date,
    rows: snapshot.projections.map(({ bbmId, name, nbaTeam, opponent, injury, stats }) => ({
      bbmId,
      name,
      nbaTeam,
      opponent,
      injury,
      stats,
    })),
  };
}

/** The days asked for, checked: in order, not after today, at most 30. */
function daysAsked(input: { from?: string; to?: string }, today: string) {
  const to = input.to ?? today;
  const from = input.from ?? addDays(to, 1 - DEFAULT_DAYS);
  if (from > to || to > today || daysBetween(from, to) + 1 > MAX_CHANGE_DAYS) {
    throw new ValidationError(
      `from and to must be in order, not after today, and at most ${MAX_CHANGE_DAYS} days apart`
    );
  }
  return { from, to };
}

async function report(
  input: { leagueKey: string; from?: string; to?: string },
  context: ToolContext
) {
  const { leagueKey } = await requireAgentLeague(context, input.leagueKey);
  const now = context.clock.now();
  const { from, to } = daysAsked(input, context.today());
  const history = context.projectionHistory();
  const end = easternStartOf(addDays(to, 1));
  // The day before is read too, so the first change has a version and a check to compare with;
  // the extra hour of a fall-back day can't push a read past the history's limit.
  const range = {
    from: new Date(Math.max(easternStartOf(addDays(from, -1)), end - MAX_HISTORY_DAYS * DAY_MS)),
    to: new Date(end),
  };
  const schedule = await slateSchedule(context.dailyStats(), leagueKey, addDays(from, -2));
  const [checks, snapshots] = await Promise.all([
    readAllChecks(history, range),
    readAllSnapshots(history, range, schedule.teams),
  ]);
  const start = easternStartOf(from);
  const timeline = snapshots.map(timelineSnapshot);
  const before = timeline.filter((snapshot) => Date.parse(snapshot.fetchedAt) < start);
  const inRange = timeline.filter((snapshot) => Date.parse(snapshot.fetchedAt) >= start);
  const changes = projectionChanges(checks, inRange, before.at(-1) ?? null);
  const timings = tipOffTimings(
    changes,
    schedule.games.filter((game) => game.date >= from && game.date <= to)
  );
  const days = datesFrom(from, to).map((date) => dayOut(date, { checks, changes, timings, now }));
  return withSource([schedule.fetchedAt], {
    source: PROJECTION_SOURCE,
    from,
    to,
    precision: `A change is placed between two checks; checks run about every 30 minutes, and a gap over ${MAX_CHECK_INTERVAL_MINUTES} minutes is listed`,
    days,
  });
}

/** `get_projection_changes`: when the owner's Basketball Monster file changed, from their saved history (FAN-195). */
export const getProjectionChangesTool = defineTool({
  name: "get_projection_changes",
  title: "Get when Basketball Monster projections changed",
  description:
    "When the user's Basketball Monster daily projections changed, from the copies Pikachu " +
    "saves at each check (check_basketball_monster_projections). For each US Eastern day from " +
    "`from` to `to` (at most 30 days, not after today; the last 7 days when left out): checks " +
    "made by outcome; updates (how many changes were not slate switches); " +
    "slate switches (when the file moved to another night's games); gaps (failed checks, and " +
    `stretches over ${MAX_CHECK_INTERVAL_MINUTES} minutes with no check), never hidden; each ` +
    "of that night's games with its tip-off and the last change for either team before it " +
    "(minutesBeforeTipOff) and how many came after; and changes, each change seen that day with its " +
    "window (from the last check that read the file to the check that saw it, US Eastern " +
    "times), the slate (the night its games are on), and for an update the players added, " +
    "removed and changed (only the parts that changed, before and after) and the 3 biggest " +
    "movers per stat. The precision is the check interval: a change happened somewhere in its " +
    "window, not at its end. kind is update, new-slate, undated (a version's night couldn't be " +
    "dated, so it isn't known whether the slate switched) or first-seen (no earlier copy). A " +
    "projection that is absent in one version is null, never 0. The history starts when Pikachu " +
    "began saving copies (the evening of 2026-12-27, US Eastern). It is the user's personal subscription data: never share it. " +
    "Days are US Eastern dates.",
  input: {
    leagueKey: leagueKeySchema.describe(
      "One of the user's leagues, from list_leagues; its rostered players' game logs give the NBA schedule"
    ),
    from: dateSchema
      .optional()
      .describe("First US Eastern date, YYYY-MM-DD; 6 days before `to` when left out"),
    to: dateSchema.optional().describe("Last US Eastern date, YYYY-MM-DD; today when left out"),
  },
  run: report,
});
