import { z } from "zod";
import { leagueKeySchema } from "../../../shared/api/daily-stats-values";
import {
  addDays,
  lastFinishedDay,
  REPORT_RULES_VERSION,
  type TeamTable,
} from "../../../shared/domain";
import { getSchedule, getWeeks } from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { findOwnLeague } from "../../services/leagues-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import { puntedCategories, puntsOut, puntsSchema } from "../punted-categories";
import { dataFingerprint, rounded, type ReportSection } from "../report-section";
import { REPORT_WRITING_RULES, WRITING_RULES_POINTER } from "../report-writing-rules";
import { categoriesOut, withSource } from "../tool-values";
import { askedTrade, tradeInput } from "../trade-inputs";
import { TRADE_WRITING_RULES } from "../trade-writing-rules";
import { actionsSection } from "./report-actions";
import { myPlayersSection, opponentPlayersSection } from "./report-players";
import { rotationsSection } from "./report-rotations";
import { tradeSection } from "./report-trade";

/** Every section of the report, by the name agents ask for: the one place a new section plugs in. */
const SECTIONS = {
  my_players: myPlayersSection,
  opponent_players: opponentPlayersSection,
  rotations: rotationsSection,
  actions: actionsSection,
  trade: tradeSection,
} as const satisfies Record<string, ReportSection>;

type SectionName = keyof typeof SECTIONS;

const SECTION_NAMES = Object.keys(SECTIONS) as [SectionName, ...SectionName[]];

/** The writing rules each section carries; the sections not listed point to the report's. */
const WRITING_RULES: Partial<Record<SectionName, object>> = {
  my_players: REPORT_WRITING_RULES,
  trade: TRADE_WRITING_RULES,
};

/** How far back to look for a finished NBA day: longer than the All-Star break. */
const LOOK_BACK_DAYS = 14;

/** Why there is no report, in place of an empty one. */
const NO_REPORT = {
  "season-not-started":
    "This league's season hasn't started, so there are no games to report yet. Tell the user; don't write a report.",
  "season-finished":
    "This league's season is over, so there is no daily report. Tell the user; don't write a report.",
  "no-finished-games":
    "Yahoo shows no finished NBA day in the last two weeks, so there is nothing to report. Tell the user; don't write a report.",
} as const;

type NoReportStatus = keyof typeof NO_REPORT;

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
    "and the last 14 days to reportDate, with shootingEfficiency, points per shooting attempt) and findings. starting is the fantasy slot that day, " +
    "not the NBA game. notPlayed lists the rest with why; injury is Yahoo's tag today. " +
    "Findings are fixed rules, each with the numbers behind it (null is unknown): blowout, " +
    "foulTrouble (weak evidence), roleChange and minutesTrend (3 straight close games) " +
    "answer yes, no or not-checked; cause lists what explains a change in minutes, or " +
    "no-verified-cause, and what couldn't be checked; a roleChange yes is a cause only when " +
    "minutes were well off normal. not-checked means unknown, never no. " +
    "None says whom to sell, hold or drop: that call is yours. " +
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
    const league = await findOwnLeague(context.leagues, leagueKey);
    const about = { leagueKey, section };
    if (league.status !== "active") {
      const now = new Date(context.clock.now()).toISOString();
      const status = league.status === "preseason" ? "season-not-started" : "season-finished";
      return noReport(status, about, [now]);
    }
    const table = await getLeagueScope(context.storage, context.leagues, leagueKey, "current");
    const { categories, currentWeek } = table.settings;
    const punted = puntedCategories(punts, categories);
    const day = await readReportDay(context, table);
    const fetchedAt = [table.fetchedAt, ...day.fetchedAt];
    if (day.date === null || day.beforeSeason) {
      return noReport(
        day.date === null ? "no-finished-games" : "season-not-started",
        about,
        fetchedAt
      );
    }
    const reportDate = day.date;
    const result = await SECTIONS[section](
      {
        leagueKey,
        teamKey: league.teamKey,
        punts: new Set(punted.map(({ statId }) => statId)),
        table,
        reportDate,
        seasonStart: day.seasonStart,
        trade,
      },
      context
    );
    return withSource([...fetchedAt, ...result.fetchedAt], {
      ...about,
      status: "ready",
      reportDate,
      week: currentWeek,
      inCurrentWeek: day.inCurrentWeek,
      rulesVersion: REPORT_RULES_VERSION,
      dataFingerprint: dataFingerprint({ reportDate, categories, data: result.data }),
      punts: puntsOut(punted),
      categories: categoriesOut(categories),
      writingRules: WRITING_RULES[section] ?? WRITING_RULES_POINTER,
      ...(rounded(result.body) as object),
    });
  },
});
