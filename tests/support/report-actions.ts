// A small made-up league for the report's actions section: two teams, their
// rosters, a schedule and a pool of available players, read through a fake
// daily-stats source. It is Wednesday 2026-11-11, 3 PM Eastern, in the week of
// 2026-11-09 to 2026-11-15.
import type { DailyStatsSource } from "../../server/fantasy/daily-stats-source";
import type { ToolContext } from "../../server/mcp/agent-tool";
import type { ReportRequest } from "../../server/mcp/report-section";
import type { PlayerListResponse } from "../../shared/api/daily-stats";
import {
  addDays,
  missingLine,
  type LeagueCategory,
  type LeagueRules,
  type RosterSlot,
  type StatLine,
} from "../../shared/domain";
import {
  buildLeagueSettings,
  buildStatLine,
  buildTeamTable,
  STANDARD_CATEGORIES,
  type TestLine,
} from "./builders";
import { fixedClock } from "./clock";
import { noProjectionHistory } from "./context";

export const LEAGUE = "466.l.1";
export const MINE = `${LEAGUE}.t.1`;
export const THEIRS = `${LEAGUE}.t.2`;
export const TODAY = "2026-11-11";
const NOW = "2026-11-11T20:00:00.000Z";

/** One made-up player: an even season of `games` games, each with `line`'s numbers. */
export interface TestPlayer {
  readonly id: number;
  readonly nbaTeam?: string;
  readonly positions?: string[];
  readonly injury?: string;
  /** The rostered player's slot; a bench slot doesn't count. */
  readonly slot?: string;
  /** Rostered in this share of Yahoo leagues, 10 when not given; null is under 1%. */
  readonly rosteredPercent?: number | null;
  readonly ownership?: PlayerListResponse["players"][number]["ownership"];
  readonly line?: TestLine;
  readonly games?: number;
  /** Games in the last 14 days, each like the season's. */
  readonly recentGames?: number;
}

/** What one test's league holds. */
export interface TestLeague {
  readonly mine: TestPlayer[];
  readonly theirs: TestPlayer[];
  readonly available: TestPlayer[];
  /** Each NBA team's game dates this week; a team not listed is missing from the schedule. */
  readonly schedule: Record<string, string[]>;
  /** NBA teams whose game today has begun. */
  readonly live?: string[];
  /** Yahoo's text for the live games can't be read. */
  readonly liveUnreadable?: boolean;
  /** The stat ids the user saved as punts; null, the default, when they never chose. */
  readonly savedPunts?: readonly string[] | null;
  /** Dates whose games are over. */
  readonly final?: string[];
  readonly slots?: RosterSlot[];
  readonly categories?: readonly LeagueCategory[];
  /** Fails Yahoo's pool pages from this position on. */
  readonly poolFailsFrom?: number;
  /** Rostered players missing from the league-wide read of game logs. */
  readonly rosteredNotRead?: readonly number[];
  readonly noOpponent?: boolean;
  /** Null when Yahoo's settings don't show that an add counts the same day. */
  readonly addsCountSameDay?: true | null;
  /** The user's adds this week, of a cap of 4. */
  readonly addsUsed?: number;
  /** The league's weekly limit; 4 adds when not given. */
  readonly weeklyAddLimit?: LeagueRules["weeklyAddLimit"];
  /** The league's season limit, of which each team has used 10; none when not given. */
  readonly seasonAddLimit?: LeagueRules["seasonAddLimit"];
  readonly tradeDeadline?: string | null;
  /** The first scoring week's first day; null leaves it out of Yahoo's weeks. */
  readonly seasonStart?: string | null;
  /** The league's status on Yahoo; active when left out. */
  readonly status?: "active" | "preseason" | "finished";
}

export const playerKey = (id: number) => `466.p.${id}`;

const ANY = ["PG", "SG", "SF", "PF", "C"];

/** One guard slot, one centre slot, a bench and an injured slot. */
export const SLOTS: RosterSlot[] = [
  { position: "G", count: 1, kind: "starting", fits: ["PG", "SG"] },
  { position: "C", count: 1, kind: "starting", fits: ["C"] },
  { position: "BN", count: 2, kind: "bench", fits: ANY },
  { position: "IL", count: 1, kind: "injured", fits: ANY },
];

function identity({ id, nbaTeam = "BOS", positions = ["C"], injury }: TestPlayer) {
  return {
    playerKey: playerKey(id),
    name: `Player ${id}`,
    nbaTeam,
    positions,
    injuryToday: injury === undefined ? null : { designation: injury, reason: null },
  };
}

/** `games` games of the player's line, summed. */
function totalLine(line: TestLine = {}, games: number): StatLine {
  const one = buildStatLine(line);
  return {
    ...one,
    stats: Object.fromEntries(
      Object.entries(one.stats).map(([statId, value]) => [
        statId,
        value.kind === "value" ? { kind: "value", value: value.value * games } : value,
      ])
    ),
  };
}

function gameLog(player: TestPlayer) {
  return {
    playerKey: playerKey(player.id),
    name: `Player ${player.id}`,
    nbaTeam: player.nbaTeam ?? "BOS",
    games: Array.from({ length: player.recentGames ?? 5 }, (_, index) => ({
      date: addDays(TODAY, -1 - index),
      state: { kind: "final" },
      line: buildStatLine(player.line),
    })),
  };
}

const percentOf = ({ rosteredPercent = 10 }: TestPlayer) => rosteredPercent;

const isStarting = (slot: string) => slot !== "BN" && slot !== "IL";

function teamDay(team: string, players: TestPlayer[], date: string) {
  return {
    teamKey: team,
    date,
    players: players.map((player) => ({
      player: identity(player),
      slot: player.slot ?? "BN",
      isStartingSlot: isStarting(player.slot ?? "BN"),
      line: date < TODAY ? buildStatLine(player.line) : missingLine("notYetPlayed"),
    })),
  };
}

function rulesOf({
  slots = SLOTS,
  categories = STANDARD_CATEGORIES,
  addsCountSameDay = true,
  addsUsed = 1,
  weeklyAddLimit = { kind: "limited", cap: 4 },
  seasonAddLimit = { kind: "unlimited" },
  tradeDeadline = null,
}: TestLeague): LeagueRules {
  const team = (teamKey: string, used: number) => ({
    teamKey,
    teamName: teamKey,
    addsThisWeek: { week: 5, used },
    addsThisSeason: 10,
    tradesThisSeason: 0,
    waiverPriority: 1,
    faabLeft: null,
  });
  return {
    leagueKey: LEAGUE,
    categories,
    rosterSlots: slots,
    seasonAddLimit,
    weeklyAddLimit,
    waivers: { type: null, days: 2, usesFaab: false },
    addsCountSameDay,
    tradeDeadline,
    tradeReview: { by: null, days: null },
    playoffStartWeek: null,
    playoffTeams: null,
    draftType: null,
    teams: [team(MINE, addsUsed), team(THEIRS, 4)],
    fetchedAt: NOW,
  };
}

/** This week's table: both teams with two games left, and their pairing. */
export function tableOf({ categories = STANDARD_CATEGORIES, noOpponent }: TestLeague) {
  const table = buildTeamTable([{}, {}], {
    settings: buildLeagueSettings({ categories, currentWeek: 5 }),
    pairings: noOpponent ? [] : [{ teamKeys: [MINE, THEIRS], winnerTeamKey: null, isTied: false }],
  });
  return {
    ...table,
    teams: table.teams.map((team) => ({
      ...team,
      games: { completed: 4, live: 0, remaining: 2 },
    })),
  };
}

/** What the report tool hands a section for the user's team in the test league. */
export function requestOf(league: TestLeague, punts: readonly string[] = []): ReportRequest {
  return {
    leagueKey: LEAGUE,
    teamKey: MINE,
    punts: new Set(punts),
    table: tableOf(league),
    reportDate: "2026-11-10",
    seasonStart: "2026-10-20",
    forScreen: false,
  };
}

function stateOf({ final, live }: TestLeague, nbaTeam: string, date: string) {
  if (final?.includes(date)) {
    return "final";
  }
  return date === TODAY && live?.includes(nbaTeam) ? "live" : "scheduled";
}

function weeksOf({ seasonStart = "2026-10-20" }: TestLeague) {
  const first = seasonStart === null ? [] : [{ week: 1, start: seasonStart, end: "2026-10-25" }];
  return [...first, { week: 5, start: "2026-11-09", end: "2026-11-15" }];
}

function sourceOf(league: TestLeague): DailyStatsSource {
  const rostered = [...league.mine, ...league.theirs];
  const byKey = new Map([...rostered, ...league.available].map((p) => [playerKey(p.id), p]));
  const known = (key: string) => {
    const player = byKey.get(key);
    if (player === undefined) {
      throw new Error(`Unknown test player ${key}`);
    }
    return player;
  };
  return {
    getTeamDay: async (_key: string, team: string, date: string) =>
      teamDay(team, team === MINE ? league.mine : league.theirs, date),
    getWeeks: async () => ({ weeks: weeksOf(league) }),
    getSchedule: async () => ({
      teams: Object.entries(league.schedule).map(([nbaTeam, dates]) => ({
        nbaTeam,
        games: dates.map((date) => ({
          date,
          state: {
            kind: stateOf(league, nbaTeam, date),
            tipOff: `${date}T23:30:00.000Z`,
            progress: { kind: "text", text: league.liveUnreadable ? "Rain delay" : "Halftime" },
          },
        })),
      })),
    }),
    getRosteredGameLogs: async () => {
      const read = rostered.filter(({ id }) => !league.rosteredNotRead?.includes(id));
      return { players: read.map(gameLog), complete: read.length === rostered.length };
    },
    getGameLogs: async (_key: string, keys: string[]) => ({
      players: keys.map((key) => gameLog(known(key))),
    }),
    getPlayerStats: async (_key: string, period: string, keys: string[]) => ({
      period,
      players: keys.map((key) => {
        const { line, games = 10 } = known(key);
        return {
          playerKey: key,
          gamesPlayed: games,
          line: games === 0 ? missingLine("didNotPlay") : totalLine(line, games),
        };
      }),
    }),
    getRosteredPercents: async (_key: string, keys: string[]) => ({
      players: keys.map((key) => ({ playerKey: key, percent: percentOf(known(key)) })),
    }),
    listPlayers: async (_key: string, { start }: { start: number }) => {
      if (league.poolFailsFrom !== undefined && start >= league.poolFailsFrom) {
        throw new Error("Yahoo failed");
      }
      const page = league.available.slice(start, start + 25);
      return {
        start,
        hasMore: page.length === 25,
        players: page.map((player) => ({
          player: identity(player),
          ownership: player.ownership ?? { kind: "freeAgent" },
          rostered: { week: 5, percent: percentOf(player), change: 0 },
          rank: player.id,
        })),
      };
    },
  } as unknown as DailyStatsSource;
}

/** The tool context over the test league. */
export function contextOf(league: TestLeague): ToolContext {
  const clock = fixedClock(NOW);
  const storage = {
    ownsLeague: async () => true,
    getPunts: async () => league.savedPunts ?? null,
  } as unknown as ToolContext["storage"];
  return {
    storage,
    clock,
    leagues: {
      listLeagues: async () => [
        {
          leagueKey: LEAGUE,
          teamKey: MINE,
          name: "Test league",
          season: 2026,
          status: league.status ?? "active",
        },
      ],
      getSeason: async () => tableOf(league),
      getWeek: async () => tableOf(league),
      getLeagueRules: async () => rulesOf(league),
    },
    dailyStats: () => ({ storage, clock, source: sourceOf(league) }),
    today: () => TODAY,
    projectionHistory: noProjectionHistory,
  };
}
