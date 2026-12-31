/**
 * One section of a league's report, read once for whoever shows it: the agent
 * tools (`answerReport`) and the Analytics screen's endpoint. Both run the same
 * rules and rankings on the same reads, so they can't disagree.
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

/** The categories to leave out of the scores. */
export interface PuntsChoice {
  readonly punted: readonly LeagueCategory[];
}

/** What to report; the caller has checked that the league is the user's and the team is in it. */
export interface DailyReportRequest<Punts extends PuntsChoice> {
  readonly leagueKey: string;
  /** The team to report on; the user's own when null. */
  readonly teamKey: string | null;
  /** The team's punts among the league's categories; null when nobody has said, which ends the report there. */
  readonly punts: (
    categories: readonly LeagueCategory[],
    teamKey: string
  ) => Punts | null | Promise<Punts | null>;
  readonly read: ReportSection;
  /** Whether the Analytics screen asks, which shows more than agents are given. */
  readonly forScreen: boolean;
}

/** A section with what every section shares, or why there is no report. */
export type DailyReport<Punts extends PuntsChoice = PuntsChoice> =
  | {
      readonly status: NoReportStatus | "punts-not-chosen";
      readonly fetchedAt: readonly string[];
    }
  | {
      readonly status: "ready";
      readonly fetchedAt: readonly string[];
      readonly reportDate: string;
      readonly week: number;
      readonly inCurrentWeek: boolean | null;
      readonly yesterday: Yesterday;
      readonly punts: Punts;
      readonly categories: readonly LeagueCategory[];
      readonly result: SectionResult;
    };

/** Reads one section of a league's report for the last finished NBA day. */
export async function readDailyReport<Punts extends PuntsChoice>(
  context: ToolContext,
  { leagueKey, teamKey: asked, punts: puntsOf, read, forScreen }: DailyReportRequest<Punts>
): Promise<DailyReport<Punts>> {
  const league = await findOwnLeague(context.leagues, leagueKey);
  if (league.status !== "active") {
    const now = new Date(context.clock.now()).toISOString();
    const status = league.status === "preseason" ? "season-not-started" : "season-finished";
    return { status, fetchedAt: [now] };
  }
  const table = await getLeagueScope(context.storage, context.leagues, leagueKey, "current");
  const { categories, currentWeek } = table.settings;
  const teamKey = asked ?? league.teamKey;
  const punts = await puntsOf(categories, teamKey);
  if (punts === null) {
    return { status: "punts-not-chosen", fetchedAt: [table.fetchedAt] };
  }
  const day = await readReportDay(context, table);
  const fetchedAt = [table.fetchedAt, ...day.fetchedAt];
  if (day.date === null || day.yesterday === null) {
    return { status: "no-finished-games", fetchedAt };
  }
  if (day.beforeSeason) {
    return { status: "season-not-started", fetchedAt };
  }
  const result = await read(
    {
      leagueKey,
      teamKey,
      punts: new Set(punts.punted.map(({ statId }) => statId)),
      table,
      reportDate: day.date,
      seasonStart: day.seasonStart,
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
    punts,
    categories,
    result,
  };
}
