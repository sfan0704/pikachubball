// A made-up daily report as the web endpoint returns it, for the Report
// screen's tests and its review screenshots. Every name and number is invented.
import {
  actionsReportSchema,
  playersReportSchema,
  type ActionsReport,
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
    cause: { result: "no-verified-cause" },
    minutesTrend: {
      result: "no",
      numbers: {
        direction: null,
        recentMinutes: [31, 30, 33],
        earlierMedian: 31.5,
        earlierGames: 8,
      },
    },
    sellHigh: { result: "no", numbers: { last14Games: 6, wellAbove: ["12"], wellBelow: ["15"] } },
    ...overrides,
  };
}

/** What a test may set on a reported player. */
interface PlayerOptions {
  readonly minutes?: number | null;
  readonly findings?: Partial<Findings>;
  readonly game?: readonly number[];
  readonly injury?: ReportedPlayer["injury"]["tag"];
  readonly categories?: readonly LeagueCategory[];
}

/** A player who played, by number: 32 minutes against a normal 31 and nothing found, unless told otherwise. */
export function buildReportedPlayer(
  id: number,
  name: string,
  { minutes = 32, findings, game, injury = null, categories }: PlayerOptions = {}
): ReportedPlayer {
  const shown = categories ?? STANDARD_CATEGORIES;
  const line = values(game ?? [0.5, 0.75, 2, 21, 7, 3, 1, 1, 2], shown);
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
        "5": { ...line["5"], numerator: Math.round((line["5"]?.value ?? 0) * 20), denominator: 20 },
      },
    },
    form: {
      season: {
        gamesPlayed: 11,
        minutesPerGame: { value: 30.8 },
        averages: values(SEASON, shown),
      },
      last14: {
        gamesPlayed: 6,
        minutesPerGame: { value: 32.1 },
        averages: values([0.49, 0.8, 2.1, 19.2, 6.5, 4, 1.2, 0.5, 2.4], shown),
      },
    },
    findings: buildFindings(findings),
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

/** A sell-high signal. */
export const SELL_HIGH: Partial<Findings> = {
  sellHigh: {
    result: "yes",
    numbers: { last14Games: 6, wellAbove: ["5", "10", "12", "17"], wellBelow: [] },
  },
};

/** Short minutes in a lopsided game. */
export const BLOWOUT: Partial<Findings> = {
  blowout: { result: "yes", numbers: { margin: 27, normalMinutes: 32 } },
  cause: { result: "verified" },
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
      of(11102, "Blake Knoll", { minutes: 29, findings: TREND_UP, injury: DAY_TO_DAY }),
      of(11103, "Casey Knoll", {
        minutes: 21,
        findings: BLOWOUT,
        game: [0.3, 1, 0, 8, 4, 2, 0, 0, 3],
      }),
      of(11104, "Devon Knoll", { findings: SELL_HIGH, game: [0.6, 0.9, 4, 31, 6, 5, 3, 1, 1] }),
      of(11105, "Emery Knoll", { minutes: 24 }),
      of(11106, "Finley Knoll"),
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
export function buildRanking(
  count: number,
  categories: readonly LeagueCategory[],
  streaming: boolean
): ActionsReady["streamingPickups"] {
  return {
    leftOut: { tooFewGames: 41, ...(streaming ? { out: 23 } : {}) },
    playersUnranked: streaming ? { "no-open-slot-game": 58 } : {},
    players: Array.from({ length: count }, (_, index) => ({
      rank: index + 1,
      playerKey: `466.p.${streaming ? 20001 + index : 20101 + index}`,
      name: `${streaming ? "Quinn" : "Rowan"} Rivers ${index + 1}`,
      nbaTeam: ["SAS", "ORL", "DAL", "CHI"][index % 4],
      eligiblePositions: index % 2 === 0 ? ["SF"] : ["PG", "SG"],
      injury: index === 3 ? DAY_TO_DAY : null,
      owner:
        index === 2
          ? { kind: "waivers" as const, clearsOn: "2026-11-12" }
          : { kind: "freeAgent" as const },
      rosteredPercent: Math.max(4, 48 - index * 2),
      averages: values(
        SEASON.map((value, at) => value * (at < 2 ? 1 : 0.7)),
        categories
      ),
      ...(streaming
        ? { openSlotGames: { dates: WEEK_LEFT.filter((_day, day) => (day + index) % 2 === 0) } }
        : {}),
    })),
  };
}

const PACE: readonly (readonly [number, number, "yes" | "no"])[] = [
  [0.471, 0.486, "yes"],
  [0.812, 0.774, "yes"],
  [58, 49, "yes"],
  [561, 574, "yes"],
  [214, 251, "no"],
  [139, 118, "yes"],
  [41, 36, "yes"],
  [22, 22, "yes"],
  [71, 64, "yes"],
];

/** A drop check for one of the user's players; "no" unless told otherwise. */
export function buildDropCheck(
  id: number,
  name: string,
  overrides: Partial<ActionsReady["dropSignals"][number]> = {}
): ActionsReady["dropSignals"][number] {
  return {
    playerKey: `466.p.${id}`,
    name,
    result: "no",
    numbers: { injury: null, last14Games: 6, betterFreeAgents: 1, poolComplete: true },
    ...overrides,
  };
}

/** This week: a close matchup, both rankings and one drop signal; checked against the contract. */
export function buildActionsReport(overrides: Partial<ActionsReady> = {}): ActionsReady {
  const categories = overrides.categories ?? STANDARD_CATEGORIES;
  const team = (n: number, left: number) => ({
    teamKey: `466.l.100000.t.${n}`,
    teamName: `Team ${n}`,
    games: { left },
  });
  const report = actionsReportSchema.parse({
    ...ready,
    categories,
    score: {
      team: team(11, 19),
      opponent: team(8, 16),
      matchup: { score: { wins: 5, losses: 3, ties: 1, unavailable: 0, complete: true } },
    },
    categoriesInPlay: Object.fromEntries(
      categories.map(({ statId }, index) => {
        const [mine, theirs, result] = PACE[index % PACE.length];
        return [
          statId,
          { result, numbers: { mine: { atPace: mine }, theirs: { atPace: theirs } } },
        ];
      })
    ),
    addsLeft: {
      mine: { thisWeek: { value: { left: 2 } } },
      theirs: { thisWeek: { value: { left: 4 } } },
    },
    openLineupSlots: {
      days: WEEK_LEFT.map((date, index) => ({ date, open: [1, 4, 0, 3, 2][index] })),
    },
    pool: { playersRead: 312, complete: true },
    streamingPickups: buildRanking(20, categories, true),
    longTermHolds: buildRanking(20, categories, false),
    dropSignals: [
      buildDropCheck(11101, "Avery Knoll"),
      buildDropCheck(11106, "Finley Knoll", {
        result: "yes",
        numbers: { injury: null, last14Games: 6, betterFreeAgents: 9, poolComplete: true },
      }),
    ],
    ...overrides,
  });
  return report as ActionsReady;
}
