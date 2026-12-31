import { AGENT_RULES, defineTool } from "../agent-tool";
import { answerReport, PUNTS_RULES, reportInput } from "../report-answer";
import { checkedTrade, tradeInput } from "../trade-inputs";
import { TRADE_WRITING_RULES } from "../trade-writing-rules";
import { tradeSection } from "./trade-section";

/** Why a trade can't be evaluated now. */
const NO_NUMBERS = {
  "season-not-started":
    "This league's season hasn't started, so there are no numbers to evaluate a trade with yet. Tell the user.",
  "season-finished":
    "This league's season is over, so there is no trade to evaluate. Tell the user.",
  "no-finished-games":
    "Yahoo shows no finished NBA day in the last two weeks, so the trade can't be evaluated now. Tell the user.",
} as const;

/** `evaluate_trade`: what one proposed trade changes for both teams, in numbers and without a verdict. */
export const evaluateTradeTool = defineTool({
  name: "evaluate_trade",
  title: "Evaluate a trade",
  description:
    "Evaluate a fantasy trade between the user's team and another team of the league: should " +
    "I make this trade, is this offer fair, who wins it, what to offer for a player. Use it " +
    "for every trade question, once per version of the trade, and never add up or compare the " +
    "players' averages yourself: an uneven trade leaves a roster spot free, which this fills " +
    "with streamers at two fixed counts. Player keys come from get_roster, the user's team " +
    "and the other one's; to find which team has a player, call search_players with the name " +
    "and status owned. It returns, for both teams, what the trade changes in every " +
    "category and the rivals beaten before and after, for the season and the last 14 days " +
    "apart; each traded player's averages, games, injury tag and scores; the streamers by " +
    "name; roster spots; and the trade deadline. It covers games up to reportDate, the last " +
    "finished NBA day. It gives numbers, no verdict: its writingRules say how to make the " +
    "call. status is ready, or says why there are no numbers, with a message. If " +
    "pool.complete is false, the streamers may not be the best available. Every fact has an " +
    "id, a source and a status (verified, estimate, not-checked); not-checked means unknown, " +
    "never no. rulesVersion and dataFingerprint show whether two results differ by rules or " +
    "by data. " +
    PUNTS_RULES +
    AGENT_RULES,
  input: { ...reportInput, ...tradeInput },
  async run({ leagueKey, punts, ...asked }, context) {
    return answerReport(context, {
      leagueKey,
      punts,
      read: tradeSection(checkedTrade(asked)),
      about: {},
      writingRules: TRADE_WRITING_RULES,
      noReport: NO_NUMBERS,
    });
  },
});
