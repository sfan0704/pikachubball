/**
 * What `get_daily_report` and `evaluate_trade` share (FAN-238): both answer for
 * one league as of its last finished NBA day, on the same rules, and wrap their
 * numbers the same way. Each tool brings its own section and words.
 */
import type { z } from "zod";
import { leagueKeySchema } from "../../shared/api/daily-stats-values";
import { REPORT_RULES_VERSION } from "../../shared/domain";
import { getPunts } from "../services/punts-service";
import { requireAgentLeague } from "./agent-access";
import type { ToolContext } from "./agent-tool";
import { readDailyReport, type NoReportStatus } from "./daily-report";
import { puntsOut, puntsSchema, userPunts } from "./punted-categories";
import { dataFingerprint, rounded, type ReportSection } from "./report-section";
import { categoriesOut, withSource } from "./tool-values";

/** The inputs both tools take. */
export const reportInput = {
  leagueKey: leagueKeySchema.describe("Exactly one league, from list_leagues: 466.l.12345"),
  punts: puntsSchema
    .optional()
    .describe(
      "Leave this out: the punts the user saved in Pikachu for this league are used. Send it only " +
        'when the user gives you different ones: the categories by name or stat id (["FT%", "TO"]), ' +
        'or "none". It counts for this call only and saves nothing'
    ),
};

/** How both tools' descriptions explain the punts in a result. */
export const PUNTS_RULES =
  "Leave punts out to use the ones the user saved in Pikachu; send them only when the user " +
  "gives different ones. puntsSource says where the punts used came from (saved or request) " +
  "and savedPunts what is saved: empty is a choice to punt nothing, null means they never " +
  "chose. If savedPunts differs from punts, tell the user both. status punts-not-chosen " +
  "means nothing is saved and none were sent: ask the user, never guess or send none. ";

/** What to do when nobody has said what the user punts. */
const PUNTS_NOT_CHOSEN =
  "The user hasn't saved any punts choice for this league in Pikachu, which isn't the same as " +
  "punting nothing, so there are no numbers yet. Ask them which categories they punt, or whether " +
  "they punt none, and call again with punts. If they save their punts in Pikachu, on the " +
  "Analytics tab under Weekly outlook, no agent has to ask again.";

/** One question to answer: the inputs as asked, and the tool's own part of the result. */
interface ReportQuestion {
  readonly leagueKey: string;
  /** Undefined when the agent sent none: the saved ones count. */
  readonly punts: z.infer<typeof puntsSchema> | undefined;
  readonly read: ReportSection;
  /** Fields that say which part of the tool answered, for a tool with parts; they come with every status. */
  readonly about?: object;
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
    punts: async (categories, teamKey) => {
      const { statIds } = await getPunts(context.storage, { leagueKey, teamKey });
      return userPunts(punts, statIds, categories);
    },
    read,
    forScreen: false,
  });
  if (report.status !== "ready") {
    const { status } = report;
    return withSource(report.fetchedAt, {
      leagueKey,
      ...about,
      status,
      message: status === "punts-not-chosen" ? PUNTS_NOT_CHOSEN : noReport[status],
    });
  }
  const { reportDate, categories, result } = report;
  const { punted, source, saved } = report.punts;
  return withSource(report.fetchedAt, {
    leagueKey,
    ...about,
    status: "ready",
    reportDate,
    week: report.week,
    inCurrentWeek: report.inCurrentWeek,
    rulesVersion: REPORT_RULES_VERSION,
    dataFingerprint: dataFingerprint({ reportDate, categories, data: result.data }),
    punts: puntsOut(punted),
    puntsSource: source,
    savedPunts: saved && puntsOut(saved),
    categories: categoriesOut(categories),
    writingRules,
    ...(rounded(result.body) as object),
  });
}
