/**
 * What `get_daily_report` and `evaluate_trade` share (FAN-238): both answer for
 * one league as of its last finished NBA day, on the same rules, and wrap their
 * numbers the same way. Each tool brings its own section and words.
 */
import type { z } from "zod";
import { leagueKeySchema } from "../../shared/api/daily-stats-values";
import {
  addDays,
  lastFinishedDay,
  REPORT_RULES_VERSION,
  type TeamTable,
} from "../../shared/domain";
import { getSchedule, getWeeks } from "../services/daily-stats-service";
import { getLeagueScope } from "../services/league-scope-service";
import { findOwnLeague } from "../services/leagues-service";
import { requireAgentLeague } from "./agent-access";
import type { ToolContext } from "./agent-tool";
import { puntedCategories, puntsOut, puntsSchema } from "./punted-categories";
import { dataFingerprint, rounded, type ReportSection } from "./report-section";
import { categoriesOut, withSource } from "./tool-values";

/** The inputs both tools take. */
export const reportInput = {
  leagueKey: leagueKeySchema.describe("Exactly one league, from list_leagues: 466.l.12345"),
  punts: puntsSchema.describe(
    'The categories the user punts in this league, by name or stat id (["FT%", "TO"]), or ' +
      "\"none\". Ask the user if you don't know; don't guess"
  ),
};

/** How far back to look for a finished NBA day: longer than the All-Star break. */
const LOOK_BACK_DAYS = 14;

/** Why a league has no numbers to give now. */
export type NoReportStatus = "season-not-started" | "season-finished" | "no-finished-games";

/** One question to answer: the inputs as asked, and the tool's own part of the result. */
interface ReportQuestion {
  readonly leagueKey: string;
  readonly punts: z.infer<typeof puntsSchema>;
  readonly read: ReportSection;
  /** Fields that say which part of the tool answered; they come with every status. */
  readonly about: object;
  readonly writingRules: object | string;
  /** What to tell the user in place of an empty result. */
  readonly noReport: Readonly<Record<NoReportStatus, string>>;
}

/** The report's day and the scoring weeks around it; no day before the league's own first week. */
async function readReportDay(context: ToolContext, { settings }: TeamTable) {
  const access = context.dailyStats();
  const { leagueKey, startWeek, currentWeek } = settings;
  const [schedule, { weeks, fetchedAt }] = await Promise.all([
    getSchedule(access, leagueKey, addDays(context.today(), -LOOK_BACK_DAYS)),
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
  };
}

/** Reads the section for the last finished NBA day and adds what every result carries, or says why there is none. */
export async function answerReport(
  context: ToolContext,
  { leagueKey: asked, punts, read, about, writingRules, noReport }: ReportQuestion
) {
  const { leagueKey } = await requireAgentLeague(context, asked);
  const without = (status: NoReportStatus, fetchedAt: readonly string[]) =>
    withSource(fetchedAt, { leagueKey, ...about, status, message: noReport[status] });
  const league = await findOwnLeague(context.leagues, leagueKey);
  if (league.status !== "active") {
    const now = new Date(context.clock.now()).toISOString();
    return without(league.status === "preseason" ? "season-not-started" : "season-finished", [now]);
  }
  const table = await getLeagueScope(context.storage, context.leagues, leagueKey, "current");
  const { categories, currentWeek } = table.settings;
  const punted = puntedCategories(punts, categories);
  const day = await readReportDay(context, table);
  const fetchedAt = [table.fetchedAt, ...day.fetchedAt];
  if (day.date === null || day.beforeSeason) {
    return without(day.date === null ? "no-finished-games" : "season-not-started", fetchedAt);
  }
  const reportDate = day.date;
  const result = await read(
    {
      leagueKey,
      teamKey: league.teamKey,
      punts: new Set(punted.map(({ statId }) => statId)),
      table,
      reportDate,
      seasonStart: day.seasonStart,
    },
    context
  );
  return withSource([...fetchedAt, ...result.fetchedAt], {
    leagueKey,
    ...about,
    status: "ready",
    reportDate,
    week: currentWeek,
    inCurrentWeek: day.inCurrentWeek,
    rulesVersion: REPORT_RULES_VERSION,
    dataFingerprint: dataFingerprint({ reportDate, categories, data: result.data }),
    punts: puntsOut(punted),
    categories: categoriesOut(categories),
    writingRules,
    ...(rounded(result.body) as object),
  });
}
