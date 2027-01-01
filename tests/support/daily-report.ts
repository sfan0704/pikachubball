// A made-up daily report as the web endpoint returns it, for the Analytics
// screen's tests and its review screenshots. Every name and number is invented.
import {
  actionsReportSchema,
  playersReportSchema,
  type ActionsReport,
  type CategoryDiffView,
  type Last30View,
  type PlayersReport,
  type ReadyReport,
  type ReportedPlayer,
} from "../../shared/api/daily-report";
import type { LeagueCategory } from "../../shared/domain";
import { STANDARD_CATEGORIES } from "./builders";

export const REPORT_FETCHED_AT = "2026-11-11T20:00:00.000Z";
/** The day before the browser tests' fixed Wednesday. */
export const REPORT_DATE = "2026-11-10";

type Findings = ReportedPlayer["findings"];
type ActionsReady = ReadyReport<ActionsReport>;
type PlayersReady = ReadyReport<PlayersReport>;

/** Season averages in the standard categories' order; another league reuses them by position. */
const SEASON = [0.472, 0.81, 1.8, 17.4, 6.2, 4.1, 1.1, 0.6, 2.2];

function values(numbers: readonly (number | null)[], categories: readonly LeagueCategory[]) {
  return Object.fromEntries(
    categories.map(({ statId }, index) => [statId, { value: numbers[index % numbers.length] }])
  );
}

/** Findings where every check was made and nothing stood out. */
export function buildFindings(overrides: Partial<Findings> = {}): Findings {
  return {
    blowout: { result: "no", numbers: { margin: 6, normalMinutes: 31 } },
    foulTrouble: { result: "no", numbers: { fouls: 2, normalMinutes: 31 } },
    roleChange: { result: "no", numbers: { started: true, startedPrevious: true } },
    cause: { result: "no-verified-cause", causes: [] },
    minutesTrend: {
      result: "no",
      numbers: {
        direction: null,
        recentMinutes: [31, 30, 33],
        earlierMedian: 31.5,
        earlierGames: 8,
      },
    },
    ...overrides,
  };
}

/** What is unusual about a game, by stat id: the difference from the average and its shade. */
type Unusual = Readonly<Record<string, readonly [difference: number, shade: 1 | 2]>>;

/** The game against the player's average: normal but for what is given. */
function buildNight(
  unusual: Unusual,
  categories: readonly LeagueCategory[]
): NonNullable<ReportedPlayer["night"]> {
  const statIds = ["2", "3", "6", "9", ...categories.map(({ statId }) => statId)];
  return {
    stats: Object.fromEntries(
      statIds.map((statId) => {
        const [difference, shade] = unusual[statId] ?? [0, 0];
        return [statId, { difference, shade }];
      })
    ),
    unusualness: Object.values(unusual).reduce((sum, [, shade]) => sum + shade, 0),
    last30: {
      gamesPlayed: 9,
      minutesPerGame: { value: 31.4 },
      averages: values([0.48, 0.79, 2, 18.1, 6.4, 4.2, 1.1, 0.5, 2.3], categories),
      shootingEfficiency: 1.13,
    },
  };
}

/** What a test may set on a reported player. */
interface PlayerOptions {
  readonly minutes?: number | null;
  readonly findings?: Partial<Findings>;
  readonly game?: readonly number[];
  readonly injury?: ReportedPlayer["injury"]["tag"];
  readonly categories?: readonly LeagueCategory[];
  /** Null for a player with too few games to compare. */
  readonly unusual?: Unusual | null;
  /** Points per shooting attempt over the last 14 days; 1.12 this season. */
  readonly shooting14?: number;
}

/** A player who played, by number: 32 minutes against a normal 31 and nothing found, unless told otherwise. */
export function buildReportedPlayer(
  id: number,
  name: string,
  {
    minutes = 32,
    findings,
    game,
    injury = null,
    categories,
    unusual = {},
    shooting14 = 1.13,
  }: PlayerOptions = {}
): ReportedPlayer {
  const shown = categories ?? STANDARD_CATEGORIES;
  const line = values(game ?? [0.5, 0.75, 2, 21, 7, 3, 1, 1, 2], shown);
  const attempts = (statId: string, denominator: number) => {
    const value = line[statId]?.value ?? 0;
    return { [statId]: { value, numerator: Math.round(value * denominator), denominator } };
  };
  return {
    playerKey: `466.p.${id}`,
    name,
    nbaTeam: ["DEN", "PHX", "MIA", "DAL"][id % 4],
    eligiblePositions: id % 2 === 0 ? ["PG", "SG"] : ["C"],
    injury: { tag: injury },
    line: {
      game: { opponent: "UTA", home: id % 2 === 0, result: "W", score: "112-106" },
      minutes: { value: minutes },
      stats: {
        ...line,
        ...attempts("5", 20),
        ...attempts("8", 4),
      },
    },
    form: {
      season: {
        gamesPlayed: 11,
        minutesPerGame: { value: 30.8 },
        averages: values(SEASON, shown),
        shootingEfficiency: 1.12,
      },
      last14: {
        gamesPlayed: 6,
        minutesPerGame: { value: 32.1 },
        averages: values([0.49, 0.8, 2.1, 19.2, 6.5, 4, 1.2, 0.5, 2.4], shown),
        shootingEfficiency: shooting14,
      },
    },
    findings: buildFindings(findings),
    night: unusual === null ? null : buildNight(unusual, shown),
  };
}

/** A minutes trend up, from the bench to a starter's minutes. */
export const TREND_UP: Partial<Findings> = {
  minutesTrend: {
    result: "yes",
    numbers: { direction: "up", recentMinutes: [28, 24, 29], earlierMedian: 17.5, earlierGames: 8 },
  },
  blowout: { result: "no", numbers: { margin: 6, normalMinutes: 18 } },
};

/** Short minutes in a lopsided game. */
export const BLOWOUT: Partial<Findings> = {
  blowout: { result: "yes", numbers: { margin: 27, normalMinutes: 32 } },
  cause: { result: "verified", causes: ["blowout"] },
};

const ready = {
  status: "ready",
  fetchedAt: REPORT_FETCHED_AT,
  reportDate: REPORT_DATE,
  inCurrentWeek: true,
  yesterday: "reported",
} as const;

/** My players (or the opponent's), one for each kind of finding; checked against the contract. */
export function buildPlayersReport(overrides: Partial<PlayersReady> = {}): PlayersReady {
  const categories = overrides.categories ?? STANDARD_CATEGORIES;
  const of = (id: number, name: string, options: PlayerOptions = {}) =>
    buildReportedPlayer(id, name, { categories, ...options });
  const report = playersReportSchema.parse({
    ...ready,
    categories,
    team: { teamKey: "466.l.100000.t.11", teamName: "Team 11" },
    players: [
      of(11101, "Avery Knoll"),
      of(11102, "Blake Knoll", {
        minutes: 29,
        findings: TREND_UP,
        injury: DAY_TO_DAY,
        unusual: { "16": [5.2, 2] },
      }),
      of(11103, "Casey Knoll", {
        minutes: 21,
        findings: BLOWOUT,
        game: [0.3, 1, 0, 8, 4, 2, 0, 0, 3],
        unusual: { "2": [-11.6, 2], "3": [-8.2, 1], "12": [-10.7, 1], "19": [2.6, 1] },
      }),
      of(11104, "Devon Knoll", {
        game: [0.6, 0.9, 4, 31, 6, 5, 3, 1, 1],
        shooting14: 1.21,
        unusual: { "5": [0.184, 1], "12": [12.9, 1] },
      }),
      of(11105, "Emery Knoll", { minutes: 23, unusual: { "2": [-8.4, 1] } }),
      of(11106, "Finley Knoll", { unusual: null }),
      of(11109, "Indigo Knoll"),
    ],
    notPlayed: [
      {
        playerKey: "466.p.11107",
        name: "Gray Knoll",
        nbaTeam: "BOS",
        reason: "did-not-play",
        injury: { tag: { designation: "O", reason: "Knee" } },
      },
      {
        playerKey: "466.p.11108",
        name: "Harper Knoll",
        nbaTeam: "LAL",
        reason: "no-game",
        injury: { tag: null },
      },
    ],
    ...overrides,
  });
  return report as PlayersReady;
}

const DAY_TO_DAY = { designation: "DTD", reason: "Ankle" };
const WEEK_LEFT = ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"];

/** A ranking of `count` made-up free agents; the third is on waivers and the fourth is hurt. */
export function buildRanking(count: number, streaming: boolean): ActionsReady["availableThisWeek"] {
  return {
    leftOut: { tooFewGames: 41, ...(streaming ? { out: 23 } : {}) },
    playersUnranked: streaming ? { "no-open-slot-game": 58 } : {},
    players: Array.from({ length: count }, (_, index) => ({
      playerKey: `466.p.${streaming ? 20001 + index : 20101 + index}`,
      name: `${streaming ? "Quinn" : "Rowan"} Rivers ${index + 1}`,
      nbaTeam: ["SAS", "ORL", "DAL", "CHI"][index % 4],
      eligiblePositions: index % 2 === 0 ? ["SF"] : ["PG", "SG"],
      injury: index === 3 ? DAY_TO_DAY : null,
      owner:
        index === 2
          ? { kind: "waivers" as const, clearsOn: "2026-11-12" }
          : { kind: "freeAgent" as const },
      ...(streaming
        ? { openSlotGames: { dates: WEEK_LEFT.filter((_day, day) => (day + index) % 2 === 0) } }
        : {}),
    })),
  };
}

/** One category's rows, which add up as the page prints them. */
function diffOf(
  [total, fromGames, final]: readonly [number, number, number],
  { direction }: LeagueCategory,
  decided: boolean
): CategoryDiffView {
  const resultOf = (value: number) =>
    value === 0 ? "tie" : value > 0 === (direction === "higher") ? "win" : "loss";
  return {
    total,
    fromGames,
    fromPlay: total - fromGames,
    toCome: final - total,
    final,
    result: resultOf(total),
    finalResult: resultOf(final),
    decided,
  };
}

/** The standard categories' total, games played and final diffs; another league reuses them by position. */
const DIFFS = [
  [0.031, 0.01, 0.018],
  [-0.012, -0.004, -0.002],
  [-2, -6, 3],
  [-38, -62, 7],
  [-33, -24, -16],
  [11, -13, 21],
  [-3, -4, 0],
  [1, -3, 3],
  [-6, -9, 0],
] as const;

const ATTEMPTS: readonly [string, number][] = [
  ["3", 9.8],
  ["6", 2.4],
  ["9", 6.6],
];

function buildOutlook(categories: readonly LeagueCategory[]): ActionsReady["outlook"] {
  const averages = (player: number): Last30View => ({
    ...Object.fromEntries(
      ATTEMPTS.map(([statId, value]) => [statId, { value, shade: 0 as const }])
    ),
    ...Object.fromEntries(
      categories.map(({ statId }, at) => [
        statId,
        { value: SEASON[at % SEASON.length], shade: (at + player) % 5 === 0 ? 1 : 0 },
      ])
    ),
  });
  return {
    diff: {
      gamesPlayed: { mine: 14, theirs: 19 },
      gamesLeft: { mine: 19, theirs: 16 },
      categories: Object.fromEntries(
        categories.map((category, at) => [
          category.statId,
          diffOf(DIFFS[at % DIFFS.length], category, at % DIFFS.length === 5),
        ])
      ),
    },
    last30: Object.fromEntries(
      [20001, 20101].flatMap((first) =>
        Array.from({ length: 20 }, (_, index) => [`466.p.${first + index}`, averages(index)])
      )
    ),
  };
}

/** This week: a close matchup, both rankings; checked against the contract. */
export function buildActionsReport(overrides: Partial<ActionsReady> = {}): ActionsReady {
  const categories = overrides.categories ?? STANDARD_CATEGORIES;
  const team = (n: number) => ({
    teamKey: `466.l.100000.t.${n}`,
    teamName: `Team ${n}`,
  });
  const report = actionsReportSchema.parse({
    ...ready,
    categories,
    score: {
      team: team(11),
      opponent: team(8),
      gamesLive: { mine: 2, theirs: 1 },
    },
    outlook: buildOutlook(categories),
    addsLeft: {
      mine: { thisWeek: { value: { left: 2 } } },
      theirs: { thisWeek: { value: { left: 4 } } },
    },
    openLineupSlots: {
      days: WEEK_LEFT.map((date, index) => ({ date, open: [1, 4, 0, 3, 2][index] })),
    },
    pool: { playersRead: 312, complete: true },
    availableThisWeek: buildRanking(20, true),
    availableThisSeason: buildRanking(20, false),
    ...overrides,
  });
  return report as ActionsReady;
}
