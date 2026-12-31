import { z } from "zod";
import { leagueKeySchema } from "../../../shared/api/daily-stats-values";
import { REPORT_RULES_VERSION } from "../../../shared/domain";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool } from "../agent-tool";
import {
  readDailyReport,
  SECTION_NAMES,
  type NoReportStatus,
  type SectionName,
} from "../daily-report";
import { puntedCategories, puntsOut, puntsSchema } from "../punted-categories";
import { dataFingerprint, rounded } from "../report-section";
import { REPORT_WRITING_RULES, WRITING_RULES_POINTER } from "../report-writing-rules";
import { categoriesOut, withSource } from "../tool-values";
import { askedTrade, tradeInput } from "../trade-inputs";
import { TRADE_WRITING_RULES } from "../trade-writing-rules";

/** The writing rules each section carries; the sections not listed point to the report's. */
const WRITING_RULES: Partial<Record<SectionName, object>> = {
  my_players: REPORT_WRITING_RULES,
  trade: TRADE_WRITING_RULES,
};

/** Why there is no report, in place of an empty one. */
const NO_REPORT: Readonly<Record<NoReportStatus, string>> = {
  "season-not-started":
    "This league's season hasn't started, so there are no games to report yet. Tell the user; don't write a report.",
  "season-finished":
    "This league's season is over, so there is no daily report. Tell the user; don't write a report.",
  "no-finished-games":
    "Yahoo shows no finished NBA day in the last two weeks, so there is nothing to report. Tell the user; don't write a report.",
};

const input = {
  leagueKey: leagueKeySchema.describe("Exactly one league, from list_leagues: 466.l.12345"),
  punts: puntsSchema.describe(
    'The categories the user punts in this league, by name or stat id (["FT%", "TO"]), or ' +
      "\"none\". Ask the user if you don't know; don't guess"
  ),
  section: z
    .enum(SECTION_NAMES)
    .describe("Which section to return: trade evaluates a trade, the others make the daily report"),
  ...tradeInput,
};

/** The answer when there is nothing to report: why, in words for the user. */
function noReport(
  status: NoReportStatus,
  { leagueKey, section }: { leagueKey: string; section: SectionName },
  fetchedAt: readonly string[]
) {
  return withSource(fetchedAt, { leagueKey, section, status, message: NO_REPORT[status] });
}

/** `get_daily_report`: one section of a league's daily report, facts and findings only. */
export const getDailyReportTool = defineTool({
  name: "get_daily_report",
  title: "Evaluate a trade, or get a section of the daily report",
  description:
    "Two jobs, on one league. 1) Evaluate a fantasy trade (should I do this trade, is this " +
    "offer fair, what to offer for a player): section trade with otherTeamKey, give and get " +
    "returns what the trade changes in every category for both teams, season and last 14 days " +
    "apart, and rivals beaten before and after. An uneven trade is filled with streamers, at " +
    "two fixed counts, so never add up players yourself. It gives numbers, no verdict: its own " +
    "writingRules say how to make the call. 2) The facts for a daily fantasy report, one " +
    "section a call: my_players (the " +
    "user's team), opponent_players (this week's opponent), both in one format, rotations " +
    "(minutes and starters across every NBA team), or actions " +
    "(the facts for deciding the rest of this week). It covers " +
    "reportDate, the last finished NBA day, never a game in progress; inCurrentWeek says " +
    "whether that day counts in the current matchup. status is ready, or says why there is no " +
    "report, with a message. players are those on the roster that day who played: line " +
    "(minutes, every league category, fouls, whether they started the NBA game), form (season " +
    "and the last 14 days to reportDate) and findings. starting is the fantasy slot that day, " +
    "not the NBA game. notPlayed lists the rest with why; injury is Yahoo's tag today. " +
    "Findings are fixed rules, each with the numbers behind it (null is unknown): blowout, " +
    "foulTrouble (weak evidence), roleChange, minutesTrend (3 straight close games) and " +
    "sellHigh answer yes, no or not-checked; cause lists what explains a change in minutes, or " +
    "no-verified-cause, and what couldn't be checked; a roleChange yes is a cause only when " +
    "minutes were well off normal. not-checked means unknown, never no. " +
    "sellHigh is evidence, not advice: the final call is yours. " +
    "rotations covers each NBA team's latest game up to reportDate, free agents included: only " +
    "players with a minutes trend or a change between starting and the bench are listed, a " +
    "finding left out was a measured no, no injury means no tag, and trendTeammateOut and " +
    "roleTeammateOut (evidence, not proof) name a regular " +
    "at their position who was out; read tradedPlayers before naming one. If coverage.complete is false, say which teams weren't read. " +
    "actions is as of now, not reportDate: score, categoriesInPlay (a pace), addsLeft, " +
    "openLineupSlots by date, and pool, the free agents and waiver players read; if " +
    "pool.complete is false, say the rankings may miss players. availableThisWeek sorts " +
    "available players by this week only, with the games that fit an open slot " +
    "(openSlotGames); availableThisSeason ignores this week. Both show every category and " +
    "leave punts out of the score only. rosterFacts lists the user's own players in roster " +
    "order with the same numbers, gamesLeft, and lineupGamesLeft, the games that fit a " +
    "starting slot; its scores compare with availableThisSeason's. rosteredPercent is the " +
    "share of all Yahoo leagues that roster a player; null means under 1%. openRosterSpots " +
    "counts spots an add could take without a drop. addsCount says when an add starts to " +
    "count. Nothing here recommends an add or a drop: that judgement is yours, so give your " +
    "reasons. Every fact has an id, a source " +
    "and a status (verified, estimate, not-checked). rulesVersion and dataFingerprint show " +
    "whether two reports differ by rules or by data. To write the report, call my_players first: " +
    "its writingRules say how, for every section but trade. Never mix leagues, change a number or " +
    "make up a cause. " +
    AGENT_RULES,
  input,
  async run({ leagueKey: asked, punts, section, ...tradeAsked }, context) {
    const trade = askedTrade(section === "trade", tradeAsked);
    const { leagueKey } = await requireAgentLeague(context, asked);
    const about = { leagueKey, section };
    const report = await readDailyReport(context, {
      ...about,
      teamKey: null,
      punts: (categories) => puntedCategories(punts, categories),
      trade,
      forScreen: false,
    });
    if (report.status !== "ready") {
      return noReport(report.status, about, report.fetchedAt);
    }
    const { reportDate, categories, result } = report;
    return withSource(report.fetchedAt, {
      ...about,
      status: "ready",
      reportDate,
      week: report.week,
      inCurrentWeek: report.inCurrentWeek,
      rulesVersion: REPORT_RULES_VERSION,
      dataFingerprint: dataFingerprint({ reportDate, categories, data: result.data }),
      punts: puntsOut(report.punted),
      categories: categoriesOut(categories),
      writingRules: WRITING_RULES[section] ?? WRITING_RULES_POINTER,
      ...(rounded(result.body) as object),
    });
  },
});
