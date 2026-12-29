import { z } from "zod";
import { dateSchema, leagueKeySchema } from "../../../shared/api/daily-stats-values";
import { ValidationError } from "../../../shared/api/errors";
import {
  addDays,
  biggestMovers,
  checkGaps,
  diffLabel,
  datesFrom,
  daysBetween,
  easternDayOf,
  easternStartOf,
  easternTimeOf,
  projectionChanges,
  tipOffTimings,
  type CheckGap,
  type DiffLabel,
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
import { changeLine, mostChangedPlayers, tidy } from "./projection-change-summary";
import { readAllChecks, readAllSnapshots, slateSchedule } from "./projection-history-reads";

/** The most days one call covers: with the day before it, a read stays within the history's 31 days. */
export const MAX_CHANGE_DAYS = 30;

/** Days covered when `from` is left out. */
const DEFAULT_DAYS = 7;

/** A stretch longer than this with no check is listed as missing: the agent checks every 30 minutes. */
export const MAX_CHECK_INTERVAL_MINUTES = 40;

/** Biggest movers listed per stat for each update, with per-player detail. */
const MOVERS_PER_STAT = 3;

/** The longest range per-player detail may cover, in days: a week of it ran to about 840 KB. */
export const MAX_DETAIL_DAYS = 2;

/** How much each change says: counts and each stat's biggest mover, or every player's moves. */
type Detail = "summary" | "players";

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

function tidyOrNull(value: number | null): number | null {
  return value === null ? null : tidy(value);
}

function statsOut(stats: PlayerChange["stats"]): Record<string, Move<number | null>> {
  return Object.fromEntries(
    Object.entries(stats).map(([id, { from, to }]) => [
      statName(id),
      { from: tidyOrNull(from), to: tidyOrNull(to) },
    ])
  );
}

function playerOut(change: PlayerChange) {
  return {
    ...named(change),
    ...(change.injury === undefined ? {} : { injury: change.injury }),
    ...(change.opponent === undefined ? {} : { opponent: change.opponent }),
    stats: statsOut(change.stats),
  };
}

/** One change in full: its window in US Eastern time, and for a same-slate update, who moved and by how much. */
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
  const updateHead = {
    ...head,
    ...(change.kind === "undated" ? { previousSlate: change.previousSlate } : {}),
    label: diffLabel(diff),
    playersChanged: diff.changed.length,
  };
  return {
    ...updateHead,
    added: diff.added.map(named),
    removed: diff.removed.map(named),
    players: diff.changed.map(playerOut),
    biggestMovers: Object.fromEntries(
      Object.entries(biggestMovers(diff.changed, MOVERS_PER_STAT)).map(([id, movers]) => [
        statName(id),
        movers.map(({ name, nbaTeam, from, to }) => ({
          name,
          nbaTeam,
          from: tidy(from),
          to: tidy(to),
        })),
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

/** A day's same-slate updates counted by label: news, a shift in other stats only, or none. */
function countLabels(changes: readonly ProjectionChange[]): Record<DiffLabel, number> {
  const counts: Record<DiffLabel, number> = { news: 0, shift: 0, none: 0 };
  for (const { kind, diff } of changes) {
    if ((kind === "update" || kind === "undated") && diff !== null) {
      counts[diffLabel(diff)] += 1;
    }
  }
  return counts;
}

/** The day a gap is listed under: the day it starts on (a missing stretch whole, even past midnight). */
function gapDay(gap: CheckGap): string {
  return easternDayOf(gap.kind === "failed" ? gap.at : gap.from);
}

/** Everything the report is built from, already read. */
interface ChangeHistory {
  readonly checks: readonly TimelineCheck[];
  readonly changes: readonly ProjectionChange[];
  readonly timings: readonly GameTiming[];
  /** Each missing or failed check, worked out once over the whole range. */
  readonly gaps: readonly CheckGap[];
  readonly detail: Detail;
  /** The first day asked for, which also lists a stretch that started before it. */
  readonly firstDay: string;
}

/** One US Eastern day: its checks, the changes seen in it, the slate switches, gaps, and each of its games' timing. */
function dayOut(date: string, history: ChangeHistory) {
  const checks = history.checks.filter((check) => easternDayOf(check.checkedAt) === date);
  const changes = history.changes.filter((change) => easternDayOf(change.seenAt) === date);
  return {
    date,
    checks: { total: checks.length, byOutcome: countOutcomes(checks) },
    updates: changes.filter((change) => change.kind !== "new-slate").length,
    updatesByLabel: countLabels(changes),
    slateSwitches: changes
      .filter((change) => change.kind === "new-slate")
      .map((change) => ({
        from: change.previousSlate,
        to: change.slate,
        window: { from: easternOrNull(change.windowStart), to: eastern(change.seenAt) },
      })),
    gaps: history.gaps
      .filter((gap) => gapDay(gap) === date || (gapDay(gap) < date && date === history.firstDay))
      .map(gapOut),
    games: history.timings.filter((timing) => timing.date === date).map(gameOut),
    mostNews: mostChangedPlayers(changes),
    changes: history.detail === "summary" ? changes.map(changeLine) : changes.map(changeOut),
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
function daysAsked(input: { from?: string; to?: string; detail: Detail }, today: string) {
  const to = input.to ?? today;
  const from = input.from ?? addDays(to, 1 - DEFAULT_DAYS);
  if (from > to || to > today || daysBetween(from, to) + 1 > MAX_CHANGE_DAYS) {
    throw new ValidationError(
      `from and to must be in order, not after today, and at most ${MAX_CHANGE_DAYS} days apart`
    );
  }
  if (input.detail === "players" && daysBetween(from, to) + 1 > MAX_DETAIL_DAYS) {
    throw new ValidationError(
      `detail players covers at most ${MAX_DETAIL_DAYS} days; ask for a shorter range or the summary`
    );
  }
  return { from, to };
}

async function report(
  input: { leagueKey: string; from?: string; to?: string; detail: Detail },
  context: ToolContext
) {
  const { leagueKey } = await requireAgentLeague(context, input.leagueKey);
  const now = context.clock.now();
  const { from, to } = daysAsked(input, context.today());
  const projectionHistory = context.projectionHistory();
  const end = easternStartOf(addDays(to, 1));
  // The day before is read too, so the first change has a version and a check to compare with;
  // the extra hour of a fall-back day can't push a read past the history's limit.
  const range = {
    from: new Date(Math.max(easternStartOf(addDays(from, -1)), end - MAX_HISTORY_DAYS * DAY_MS)),
    to: new Date(end),
  };
  const schedule = await slateSchedule(context.dailyStats(), leagueKey, addDays(from, -2));
  const [checks, snapshots] = await Promise.all([
    readAllChecks(projectionHistory, range),
    readAllSnapshots(projectionHistory, range, schedule.teams),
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
  // Gaps are worked out once over the whole range, so a stretch past midnight is listed once, whole.
  const gaps = checkGaps(
    checks,
    { start, end: Math.min(end, now) },
    MAX_CHECK_INTERVAL_MINUTES * MINUTE_MS
  );
  const history = { checks, changes, timings, gaps, detail: input.detail, firstDay: from };
  const days = datesFrom(from, to).map((date) => dayOut(date, history));
  return withSource([schedule.fetchedAt], {
    source: PROJECTION_SOURCE,
    from,
    to,
    detail: input.detail,
    precision:
      "A change happened somewhere in its window, not at its end: the window's minutes are the precision. " +
      `Checks run every 10 to 30 minutes; a stretch over ${MAX_CHECK_INTERVAL_MINUTES} minutes with none is a gap`,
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
    "removed and changed. Each update is labelled news (a player's minutes, injury status or " +
    "opponent moved, or a player was added or removed), shift (only other stats moved: the file " +
    "often swings a whole team's stats 2-3% back and forth, which is not news) or none; " +
    "updatesByLabel counts them per day, and mostNews lists the 5 players with news in the most " +
    "updates. detail summary (the default) gives each change as one line (window, label, the news " +
    "or the teams that shifted, and the biggest points move, else minutes); detail players " +
    `(at most ${MAX_DETAIL_DAYS} days) lists every player added, removed and changed (only the ` +
    "parts that changed, before and after) and the 3 biggest movers per stat. A gap is listed " +
    "once, under the day it starts on, whole even past midnight. The precision is each " +
    "window's length: a change happened somewhere in its window, not at its end. kind is update, new-slate, undated (a version's night couldn't be " +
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
    detail: z
      .enum(["summary", "players"])
      .default("summary")
      .describe(`summary, or players for every player's moves (at most ${MAX_DETAIL_DAYS} days)`),
  },
  run: report,
});
