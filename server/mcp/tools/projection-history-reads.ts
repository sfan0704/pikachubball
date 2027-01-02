import { ValidationError } from "../../../shared/api/errors";
import type { SlateGame, TeamGameDates } from "../../../shared/domain";
import { getSchedule, type DailyStatsAccess } from "../../services/daily-stats-service";
import type {
  HistoryPage,
  HistoryRange,
  ProjectionCheckRecord,
  ProjectionSnapshotRecord,
  SkippedSnapshotRecord,
  SupabaseProjectionHistory,
} from "../../storage/projection-history";

/** Reads past one page; 10 pages is 2,000 snapshots or 50,000 checks, far beyond 31 days of checks. */
const MAX_PAGES = 10;

const TOO_MUCH_HISTORY = "Too much projection history in that range; ask for fewer days";

/** The NBA schedule from a date on, for dating snapshots, and each game once with its tip-off. */
export interface SlateSchedule {
  readonly fetchedAt: string;
  readonly teams: readonly TeamGameDates[];
  readonly games: readonly SlateGame[];
}

/**
 * Every NBA team's games from `from` on (as far back as Yahoo's game logs
 * reach, about two months), from the league's rostered players' game logs.
 */
export async function slateSchedule(
  access: DailyStatsAccess,
  leagueKey: string,
  from: string
): Promise<SlateSchedule> {
  const schedule = await getSchedule(access, leagueKey, from);
  const games = new Map<string, SlateGame>();
  for (const { nbaTeam, games: teamGames } of schedule.teams) {
    for (const { gameId, date, opponent, isHome, state } of teamGames) {
      const [home, away] = isHome ? [nbaTeam, opponent] : [opponent, nbaTeam];
      games.set(gameId, { date, home, away, tipOff: state.tipOff });
    }
  }
  return {
    fetchedAt: schedule.fetchedAt,
    teams: schedule.teams,
    games: [...games.values()].sort(
      (a, b) => a.tipOff.localeCompare(b.tipOff) || a.home.localeCompare(b.home)
    ),
  };
}

/** Every item of a range, reading again from just after the last one while a read stops at its cap. */
async function readAll<Item>(
  range: HistoryRange,
  read: (range: HistoryRange) => Promise<HistoryPage<Item>>,
  timeOf: (item: Item) => string
): Promise<Item[]> {
  const items: Item[] = [];
  let from = range.from;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await read({ from, to: range.to });
    items.push(...result.items);
    const last = result.items.at(-1);
    if (!result.limitReached || last === undefined) {
      return items;
    }
    from = new Date(Date.parse(timeOf(last)) + 1);
  }
  throw new ValidationError(TOO_MUCH_HISTORY);
}

/** Every check in the range, oldest first. */
export function readAllChecks(
  history: Pick<SupabaseProjectionHistory, "readChecks">,
  range: HistoryRange
): Promise<ProjectionCheckRecord[]> {
  return readAll(
    range,
    (part) => history.readChecks(part),
    (check) => check.checkedAt
  );
}

/** Every snapshot read in a range, and every stored row skipped as unreadable. */
export interface SnapshotsAndSkipped {
  readonly snapshots: readonly ProjectionSnapshotRecord[];
  readonly skipped: readonly SkippedSnapshotRecord[];
}

/**
 * Every snapshot in the range, oldest first, dated against `schedule`, with
 * the unreadable stored rows named. Paging follows rows read (kept or
 * skipped), so a full page of bad rows cannot stop the read early.
 */
export async function readAllSnapshots(
  history: Pick<SupabaseProjectionHistory, "readSnapshots">,
  range: HistoryRange,
  schedule: readonly TeamGameDates[]
): Promise<SnapshotsAndSkipped> {
  const snapshots: ProjectionSnapshotRecord[] = [];
  const skipped: SkippedSnapshotRecord[] = [];
  let from = range.from;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await history.readSnapshots({ from, to: range.to }, schedule);
    snapshots.push(...result.items);
    skipped.push(...result.skipped);
    if (!result.limitReached) {
      return { snapshots, skipped };
    }
    if (result.lastReadAt === null) {
      throw new ValidationError(TOO_MUCH_HISTORY);
    }
    from = new Date(Date.parse(result.lastReadAt) + 1);
  }
  throw new ValidationError(TOO_MUCH_HISTORY);
}
