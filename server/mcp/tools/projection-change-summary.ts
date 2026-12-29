import { easternTimeOf, type PlayerChange, type ProjectionChange } from "../../../shared/domain";

/** Players listed per day as the most often changed. */
const MOST_CHANGED_PLAYERS = 5;

/** The stats a summary line names a mover for, first one present wins: points, then minutes. */
const SUMMARY_STATS: readonly (readonly [string, string])[] = [
  ["12", "PTS"],
  ["2", "MIN"],
];

const MINUTE_MS = 60_000;

/** A projection as Basketball Monster writes it: three decimals, without the float noise of sums like 11.100000000000001. */
export function tidy(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** A window as one phrase: "16:30–17:00 (30 min)", with the start's date when it is on an earlier day. */
function windowPhrase(change: ProjectionChange): string {
  const [seenDay = "", seenTime = ""] = easternTimeOf(Date.parse(change.seenAt)).split(" ");
  if (change.windowStart === null) {
    return `up to ${seenTime} (no earlier check)`;
  }
  const [startDay = "", startTime = ""] = easternTimeOf(Date.parse(change.windowStart)).split(" ");
  const minutes = Math.round(
    (Date.parse(change.seenAt) - Date.parse(change.windowStart)) / MINUTE_MS
  );
  const start = startDay === seenDay ? startTime : `${startDay} ${startTime}`;
  return `${start}–${seenTime} (${minutes} min)`;
}

/** The player whose points (else minutes) moved most, as "Name (TEAM) PTS 20 → 24"; null when no one's did. */
function biggestMove(changed: readonly PlayerChange[]): string | null {
  for (const [statId, label] of SUMMARY_STATS) {
    let best: { player: PlayerChange; from: number; to: number } | null = null;
    for (const player of changed) {
      const move = player.stats[statId];
      if (move?.from == null || move.to == null) {
        continue;
      }
      if (best === null || Math.abs(move.to - move.from) > Math.abs(best.to - best.from)) {
        best = { player, from: move.from, to: move.to };
      }
    }
    if (best !== null) {
      const { player, from, to } = best;
      return `${player.name} (${player.nbaTeam}) ${label} ${tidy(from)} → ${tidy(to)}`;
    }
  }
  return null;
}

function countPhrase(count: number, what: string): string[] {
  return count === 0 ? [] : [`${count} ${what}`];
}

/** One change as one line: when, what kind, and for an update its counts and biggest move. */
export function changeLine(change: ProjectionChange): string {
  const when = windowPhrase(change);
  const { diff } = change;
  if (change.kind === "first-seen" || diff === null) {
    return `${when}: first copy, ${change.slate ?? "undated"} slate, ${change.rows} players`;
  }
  if (change.kind === "new-slate") {
    return `${when}: new slate ${change.previousSlate ?? "?"} → ${change.slate ?? "?"}, ${change.rows} players`;
  }
  const counts = [
    `${diff.changed.length} players changed`,
    ...countPhrase(
      diff.changed.filter((player) => player.injury !== undefined).length,
      "injury changes"
    ),
    ...countPhrase(diff.added.length, "added"),
    ...countPhrase(diff.removed.length, "removed"),
  ].join(", ");
  const move = biggestMove(diff.changed);
  const kind =
    change.kind === "undated"
      ? `undated update (previous slate ${change.previousSlate ?? "?"})`
      : "update";
  return `${when}: ${kind}, ${counts}${move === null ? "" : `; biggest ${move}`}`;
}

/** The players changed in the most of a day's updates, as "Name (TEAM): N updates", most first. */
export function mostChangedPlayers(changes: readonly ProjectionChange[]): string[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const change of changes) {
    if (change.kind === "new-slate" || change.kind === "first-seen") {
      continue;
    }
    for (const player of change.diff?.changed ?? []) {
      const label = `${player.name} (${player.nbaTeam})`;
      counts.set(player.bbmId, { label, count: (counts.get(player.bbmId)?.count ?? 0) + 1 });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, MOST_CHANGED_PLAYERS)
    .map(({ label, count }) => `${label}: ${count} update${count === 1 ? "" : "s"}`);
}
