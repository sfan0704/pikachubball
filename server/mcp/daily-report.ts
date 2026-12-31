/**
 * One section of a league's daily report, read once for whoever shows it: the
 * agent tool `get_daily_report` and the Analytics screen's endpoint. Both run the
 * same rules and rankings on the same reads, so they can't disagree.
 */
import {
  addDays,
  lastFinishedDay,
  type DatedGame,
  type LeagueCategory,
  type TeamTable,
} from "../../shared/domain";
import { getSchedule, getWeeks } from "../services/daily-stats-service";
import { getLeagueScope } from "../services/league-scope-service";
import { findOwnLeague } from "../services/leagues-service";
import type { ToolContext } from "./agent-tool";
import type { ReportSection, SectionResult } from "./report-section";
import type { AskedTrade } from "./trade-inputs";
import { actionsSection } from "./tools/report-actions";
import { myPlayersSection, opponentPlayersSection } from "./tools/report-players";
import { rotationsSection } from "./tools/report-rotations";
import { tradeSection } from "./tools/report-trade";

/** Every section's name, as agents ask for it. */
export const SECTION_NAMES = [
  "my_players",
  "opponent_players",
  "rotations",
  "actions",
  "trade",
] as const;

/** A section's name. */
export type SectionName = (typeof SECTION_NAMES)[number];

/**
 * The section a name stands for; with `SECTION_NAMES`, where a new section
 * plugs in. A switch, so a name from a request never picks what is called.
 */
function sectionNamed(name: SectionName): ReportSection {
  switch (name) {
    case "my_players":
      return myPlayersSection;
    case "opponent_players":
      return opponentPlayersSection;
    case "rotations":
      return rotationsSection;
    case "actions":
      return actionsSection;
    case "trade":
      return tradeSection;
  }
}

/** How far back to look for a finished NBA day: longer than the All-Star break. */
const LOOK_BACK_DAYS = 14;

/** Why a league has no report now. */
export type NoReportStatus = "season-not-started" | "season-finished" | "no-finished-games";

/**
 * What yesterday was: the day reported (or an earlier one), a day without NBA
 * games, or one with a game still without a final, so the report stays on the
 * day before it.
 */
export type Yesterday = "reported" | "no-games" | "not-finished";

function yesterdayOf(games: readonly DatedGame[], reportDate: string, today: string): Yesterday {
  const yesterday = addDays(today, -1);
  if (reportDate >= yesterday) {
    return "reported";
  }
  return games.some(({ date }) => date === yesterday) ? "not-finished" : "no-games";
}

/** The report's day and the scoring weeks around it; no day before the league's own first week. */
async function readReportDay(context: ToolContext, { settings }: TeamTable) {
  const access = context.dailyStats();
  const today = context.today();
  const { leagueKey, startWeek, currentWeek } = settings;
  const [schedule, { weeks, fetchedAt }] = await Promise.all([
    getSchedule(access, leagueKey, addDays(today, -LOOK_BACK_DAYS)),
    getWeeks(access, leagueKey),
  ]);
  const games = schedule.teams.flatMap((team) => team.games);
  const date = lastFinishedDay(games, context.clock.now());
  const seasonStart = weeks.find(({ week }) => week === startWeek)?.start;
  const weekStart = weeks.find(({ week }) => week === currentWeek)?.start;
  return {
    fetchedAt: [schedule.fetchedAt, fetchedAt],
    date,
    seasonStart: seasonStart ?? null,
    beforeSeason: date !== null && seasonStart !== undefined && date < seasonStart,
    /** Whether that day counts in the current matchup; null when Yahoo doesn't date the week. */
    inCurrentWeek: date === null || weekStart === undefined ? null : date >= weekStart,
    yesterday: date === null ? null : yesterdayOf(games, date, today),
  };
}

/** What to report; the caller has checked that the league is the user's and the team is in it. */
export interface DailyReportRequest {
  readonly leagueKey: string;
  /** The team to report on; the user's own when null. */
  readonly teamKey: string | null;
  /** Picks the punted ones out of the league's categories, or refuses a name it doesn't have. */
  readonly punts: (categories: readonly LeagueCategory[]) => readonly LeagueCategory[];
  readonly section: SectionName;
  /** The trade to evaluate; null for every section but trade. */
  readonly trade: AskedTrade | null;
  /** Whether the Analytics screen asks, which shows more than agents are given. */
  readonly forScreen: boolean;
}

/** A section with what every section shares, or why there is no report. */
export type DailyReport =
  | { readonly status: NoReportStatus; readonly fetchedAt: readonly string[] }
  | {
      readonly status: "ready";
      readonly fetchedAt: readonly string[];
      readonly reportDate: string;
      readonly week: number;
      readonly inCurrentWeek: boolean | null;
      readonly yesterday: Yesterday;
      readonly punted: readonly LeagueCategory[];
      readonly categories: readonly LeagueCategory[];
      readonly result: SectionResult;
    };

/** Reads one section of a league's report for the last finished NBA day. */
export async function readDailyReport(
  context: ToolContext,
  { leagueKey, teamKey, punts, section, trade, forScreen }: DailyReportRequest
): Promise<DailyReport> {
  const league = await findOwnLeague(context.leagues, leagueKey);
  if (league.status !== "active") {
    const now = new Date(context.clock.now()).toISOString();
    const status = league.status === "preseason" ? "season-not-started" : "season-finished";
    return { status, fetchedAt: [now] };
  }
  const table = await getLeagueScope(context.storage, context.leagues, leagueKey, "current");
  const { categories, currentWeek } = table.settings;
  const punted = punts(categories);
  const day = await readReportDay(context, table);
  const fetchedAt = [table.fetchedAt, ...day.fetchedAt];
  if (day.date === null || day.yesterday === null) {
    return { status: "no-finished-games", fetchedAt };
  }
  if (day.beforeSeason) {
    return { status: "season-not-started", fetchedAt };
  }
  const readSection = sectionNamed(section);
  const result = await readSection(
    {
      leagueKey,
      teamKey: teamKey ?? league.teamKey,
      punts: new Set(punted.map(({ statId }) => statId)),
      table,
      reportDate: day.date,
      seasonStart: day.seasonStart,
      trade,
      forScreen,
    },
    context
  );
  return {
    status: "ready",
    fetchedAt: [...fetchedAt, ...result.fetchedAt],
    reportDate: day.date,
    week: currentWeek,
    inCurrentWeek: day.inCurrentWeek,
    yesterday: day.yesterday,
    punted,
    categories,
    result,
  };
}
