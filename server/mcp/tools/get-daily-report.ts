import { z } from "zod";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { answerReport, PUNTS_RULES, reportInput } from "../report-answer";
import type { ReportSection } from "../report-section";
import { REPORT_WRITING_RULES, WRITING_RULES_POINTER } from "../report-writing-rules";
import { actionsSection } from "./report-actions";
import { myPlayersSection, opponentPlayersSection } from "./report-players";
import { rotationsSection } from "./report-rotations";

/** Every section of the report, by the name agents ask for: the one place a new section plugs in. */
const SECTIONS = {
  my_players: myPlayersSection,
  opponent_players: opponentPlayersSection,
  rotations: rotationsSection,
  actions: actionsSection,
} as const satisfies Record<string, ReportSection>;

type SectionName = keyof typeof SECTIONS;

const SECTION_NAMES = Object.keys(SECTIONS) as [SectionName, ...SectionName[]];

/** Why there is no report, in place of an empty one. */
const NO_REPORT = {
  "season-not-started":
    "This league's season hasn't started, so there are no games to report yet. Tell the user; don't write a report.",
  "season-finished":
    "This league's season is over, so there is no daily report. Tell the user; don't write a report.",
  "no-finished-games":
    "Yahoo shows no finished NBA day in the last two weeks, so there is nothing to report. Tell the user; don't write a report.",
} as const;

const input = {
  ...reportInput,
  section: z.enum(SECTION_NAMES).describe("Which section of the report to return"),
};

/** `get_daily_report`: one section of a league's daily report, facts and findings only. */
export const getDailyReportTool = defineTool({
  name: "get_daily_report",
  title: "Get a section of the daily report",
  description:
    "The facts for a daily fantasy report on one league, one section a call: my_players (the " +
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
    "actions is as of now, not reportDate: score, categoryChances (each category's projected " +
    "finals and chance to win, 0 to 1, a tie counting as half; it assumes no adds), addsLeft by week and season, " +
    "openLineupSlots by date, and pool, the free agents and waiver players read; if " +
    "pool.complete is false, say the rankings may miss players. availableThisWeek lists " +
    "available players by plan.winsAdded, the category wins one open roster spot is expected to " +
    "add this week if that player is added first and the best adds follow; plan.ownWinsAdded is " +
    "their own part. countedNights are the nights they fill from plan.startOn, unusedNights also " +
    "fit but waiting or a later add brings more, and plan.plannedAdds may be below order.addsAllowed, " +
    "a ceiling and never a target. order.winsByAdds says what each more add brings; " +
    "hypothetical means no adds are left. Later adds aren't named, and the production lost by a " +
    "drop isn't subtracted. order.kind none gives the reason nobody is listed; equal-weights is " +
    "a week without an opponent. availableThisSeason ignores this week, every category counting the same. Neither lists players out for " +
    "the season (Yahoo's OFS tag). Both show every category and " +
    "leave punts out of the score only. rosterFacts lists the user's own players in roster " +
    "order with the same numbers, gamesLeft, and lineupGamesLeft, the games that fit a " +
    "starting slot; its scores compare with availableThisSeason's. rosteredPercent is the " +
    "share of all Yahoo leagues that roster a player; null means under 1%. openRosterSpots " +
    "counts spots an add could take without a drop. addsCount says when an add starts to " +
    "count. Nothing here recommends an add or a drop: that judgement is yours, so give your " +
    "reasons. Every fact has an id, a source " +
    "and a status (verified, estimate, not-checked). rulesVersion and dataFingerprint show " +
    "whether two reports differ by rules or by data. To write the report, call my_players first: " +
    "its writingRules say how, for every section. For a trade, use evaluate_trade. Never mix leagues, change a number or " +
    "make up a cause. " +
    PUNTS_RULES +
    AGENT_RULES,
  input,
  async run({ leagueKey, punts, section }, context) {
    return answerReport(context, {
      leagueKey,
      punts,
      read: SECTIONS[section],
      about: { section },
      writingRules: section === "my_players" ? REPORT_WRITING_RULES : WRITING_RULES_POINTER,
      noReport: NO_REPORT,
    });
  },
});
