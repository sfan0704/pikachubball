// A made-up NBA for the report's rotations section: each player's NBA team,
// owner, minutes on consecutive December dates and starts, read through a fake
// daily-stats source. The report covers Dec 6.
import { vi } from "vitest";
import type { DailyStatsSource } from "../../server/fantasy/daily-stats-source";
import type { ToolContext } from "../../server/mcp/agent-tool";
import { measured, missing } from "../../shared/domain";
import { buildTeamTable } from "./builders";
import { noProjectionHistory } from "./context";
import { decemberGames } from "./report-games";

export const LEAGUE = "466.l.1";
export const REPORT_DATE = "2026-12-06";
const NOW = "2026-12-07T15:00:00.000Z";
const PAGE = 25;

/** One made-up player. */
export interface RotationTestPlayer {
  readonly id: number;
  readonly nbaTeam: string;
  readonly positions?: string[];
  readonly injury?: string;
  /** Rostered in the fantasy league; otherwise a free agent. */
  readonly rostered?: boolean;
  /** Minutes on Dec 1, 2, 3 and so on; null sat out. */
  readonly minutes: (number | null)[];
  /** The dates they started. */
  readonly startedOn?: string[];
}

/** What goes wrong in one test. */
export interface RotationFailures {
  /** NBA teams whose game logs fail. */
  readonly logsOf?: string[];
  /** Dates whose starts fail. */
  readonly startsOn?: string[];
  /** Fails the available players' pages from this position on. */
  readonly listFrom?: number;
}

export const playerKey = (id: number) => `466.p.${id}`;

const logOf = (player: RotationTestPlayer) =>
  decemberGames(...player.minutes).map((game, index) => ({
    ...game,
    gameId: `${player.nbaTeam}-${index}`,
    opponent: "XXX",
    isHome: true,
    minutes: game.line.stats["2"] ?? missing("didNotPlay"),
  }));

function listRow({ id, nbaTeam, positions = ["SF"], injury, rostered }: RotationTestPlayer) {
  return {
    player: {
      playerKey: playerKey(id),
      name: `Player ${id}`,
      nbaTeam,
      positions,
      injuryToday: injury === undefined ? null : { designation: injury, reason: null },
    },
    ownership: rostered
      ? { kind: "team", teamKey: `${LEAGUE}.t.1`, teamName: "Team 1" }
      : { kind: "freeAgent" },
    rostered: { week: 5, percent: 10, change: 0 },
    rank: id,
  };
}

/** The section's request and context over the made-up players, and the source's calls. */
export function rotationsOver(
  players: readonly RotationTestPlayer[],
  failures: RotationFailures = {}
) {
  const byKey = new Map(players.map((player) => [playerKey(player.id), player]));
  const known = (key: string) => {
    const player = byKey.get(key);
    if (player === undefined) {
      throw new Error(`Unknown test player ${key}`);
    }
    return player;
  };
  const fail = (when: boolean | undefined) => {
    if (when) {
      throw new Error("Yahoo failed");
    }
  };
  const source = {
    listPlayers: vi.fn(async (_key: string, query: { status: string; start: number }) => {
      const owned = query.status === "owned";
      fail(!owned && failures.listFrom !== undefined && query.start >= failures.listFrom);
      const page = players
        .filter((player) => (player.rostered ?? false) === owned)
        .slice(query.start, query.start + PAGE);
      return { start: query.start, hasMore: page.length === PAGE, players: page.map(listRow) };
    }),
    getGameLogs: vi.fn(async (_key: string, keys: readonly string[]) => {
      fail(keys.some((key) => failures.logsOf?.includes(known(key).nbaTeam)));
      return {
        players: keys.map((key) => ({
          playerKey: key,
          nbaTeam: known(key).nbaTeam,
          games: logOf(known(key)),
        })),
      };
    }),
    getFoulsAndStarts: vi.fn(async (_key: string, date: string, keys: readonly string[]) => {
      fail(failures.startsOn?.includes(date));
      return {
        date,
        players: keys.map((key) => ({
          playerKey: key,
          fouls: measured(1),
          fouledOut: measured(false),
          started: measured(known(key).startedOn?.includes(date) ?? false),
        })),
      };
    }),
  };
  const clock = { now: () => Date.parse(NOW) };
  const storage = { ownsLeague: async () => true } as unknown as ToolContext["storage"];
  const context = {
    storage,
    clock,
    dailyStats: () => ({ storage, clock, source: source as unknown as DailyStatsSource }),
    today: () => "2026-12-07",
    projectionHistory: noProjectionHistory,
  } as unknown as ToolContext;
  const request = {
    leagueKey: LEAGUE,
    teamKey: `${LEAGUE}.t.1`,
    punts: new Set<string>(),
    table: buildTeamTable([{}, {}]),
    reportDate: REPORT_DATE,
    seasonStart: null,
    trade: null,
    forScreen: false,
  };
  return { context, request, source };
}
