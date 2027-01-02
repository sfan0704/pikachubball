import type { Request, Response } from "express";
import {
  actionsReportSchema,
  dailyReportRequestSchema,
  playersReportSchema,
  type ReportSectionName,
} from "../../../shared/api/daily-report";
import { ForbiddenError } from "../../../shared/api/errors";
import { toolContext } from "../../mcp/agent-tool";
import { readDailyReport, type DailyReport } from "../../mcp/daily-report";
import { rounded, type ReportSection } from "../../mcp/report-section";
import { withSource } from "../../mcp/tool-values";
import { actionsSection } from "../../mcp/tools/report-actions";
import { myPlayersSection, opponentPlayersSection } from "../../mcp/tools/report-players";
import type { ServerDependencies } from "../dependencies";
import { asyncHandler } from "../middleware/error-handler";
import { parseClientInput } from "./client-input";
import { getRequestContext } from "../request-context";

/** The section a name stands for. A switch, so a name from a request never picks what is called. */
function sectionNamed(name: ReportSectionName): ReportSection {
  switch (name) {
    case "my_players":
      return myPlayersSection;
    case "opponent_players":
      return opponentPlayersSection;
    case "actions":
      return actionsSection;
  }
}

/** The response before its schema keeps only what the screen shows. */
function bodyOf(report: DailyReport): object {
  if (report.status !== "ready") {
    return withSource(report.fetchedAt, { status: report.status });
  }
  const { status, reportDate, inCurrentWeek, yesterday, categories, result } = report;
  return withSource(report.fetchedAt, {
    status,
    reportDate,
    inCurrentWeek,
    yesterday,
    categories,
    // Rounded like the tool's answer, so both show the same numbers.
    ...(rounded(result.body) as object),
  });
}

/** Thin HTTP adapter for the Analytics screen: the agent tool's sections, read by the same code. */
export function createDailyReportController(
  dependencies: Pick<ServerDependencies, "createFantasyDataSource" | "createDailyStatsSource">
) {
  return {
    /** `GET /api/leagues/:key/teams/:team/report/:section?punts=` */
    getDailyReport: asyncHandler(async (req: Request, res: Response) => {
      const request = parseClientInput(dailyReportRequestSchema, { ...req.query, ...req.params });
      const { key: leagueKey, team: teamKey, section, punts = [] } = request;
      const context = toolContext(getRequestContext(req), dependencies);
      if (!(await context.storage.ownsLeague(leagueKey))) {
        throw new ForbiddenError("League not available to this account");
      }
      const report = await readDailyReport(context, {
        leagueKey,
        teamKey,
        // The saved punts may name a category the league has since dropped; there is nothing left to punt.
        punts: (categories) => ({
          punted: categories.filter(({ statId }) => punts.includes(statId)),
        }),
        read: sectionNamed(section),
        forScreen: true,
      });
      const schema = section === "actions" ? actionsReportSchema : playersReportSchema;
      res.json(schema.parse(bodyOf(report)));
    }),
  };
}
