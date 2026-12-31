/**
 * What `get_daily_report` and `evaluate_trade` share (FAN-238): both answer for
 * one league as of its last finished NBA day, on the same rules, and wrap their
 * numbers the same way. Each tool brings its own section and words.
 */
import type { z } from "zod";
import { leagueKeySchema } from "../../shared/api/daily-stats-values";
import { REPORT_RULES_VERSION } from "../../shared/domain";
import { requireAgentLeague } from "./agent-access";
import type { ToolContext } from "./agent-tool";
import { readDailyReport, type NoReportStatus } from "./daily-report";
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

/** Reads the section for the last finished NBA day and adds what every result carries, or says why there is none. */
export async function answerReport(
  context: ToolContext,
  { leagueKey: asked, punts, read, about, writingRules, noReport }: ReportQuestion
) {
  const { leagueKey } = await requireAgentLeague(context, asked);
  const report = await readDailyReport(context, {
    leagueKey,
    teamKey: null,
    punts: (categories) => puntedCategories(punts, categories),
    read,
    forScreen: false,
  });
  if (report.status !== "ready") {
    const { status } = report;
    return withSource(report.fetchedAt, {
      leagueKey,
      ...about,
      status,
      message: noReport[status],
    });
  }
  const { reportDate, categories, result } = report;
  return withSource(report.fetchedAt, {
    leagueKey,
    ...about,
    status: "ready",
    reportDate,
    week: report.week,
    inCurrentWeek: report.inCurrentWeek,
    rulesVersion: REPORT_RULES_VERSION,
    dataFingerprint: dataFingerprint({ reportDate, categories, data: result.data }),
    punts: puntsOut(report.punted),
    categories: categoriesOut(categories),
    writingRules,
    ...(rounded(result.body) as object),
  });
}
