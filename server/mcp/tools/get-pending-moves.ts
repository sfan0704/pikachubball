import { leagueKeySchema } from "../../../shared/api/daily-stats-values";
import type { TradeReview } from "../../../shared/domain";
import type { PendingTrade, WaiverClaim } from "../../fantasy/daily-stats-source";
import { getPendingMoves } from "../../services/daily-stats-service";
import { getLeagueRules } from "../../services/league-scope-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { knownSetting, withSource } from "../tool-values";

type WaitsOn = "you" | "otherTeam" | "leagueVote" | "commissioner";

const REVIEWERS: Readonly<Record<"vote" | "commissioner", WaitsOn>> = {
  vote: "leagueVote",
  commissioner: "commissioner",
};

/**
 * Who has to act next: a proposed trade waits on the team it was sent to, an
 * accepted one on the league's review. Anything else Yahoo doesn't say.
 */
function waitsOn(trade: PendingTrade, teamKey: string, review: TradeReview): WaitsOn | null {
  if (trade.status === "proposed") {
    return trade.receiver.teamKey === teamKey ? "you" : "otherTeam";
  }
  if (trade.status === "accepted" && (review.by === "vote" || review.by === "commissioner")) {
    return REVIEWERS[review.by];
  }
  return null;
}

function claimOut(claim: WaiverClaim) {
  return {
    transactionKey: claim.transactionKey,
    status: claim.status,
    add: claim.add,
    drop: claim.drop,
    faabBid: knownSetting(claim.faabBid),
    priority: knownSetting(claim.priority),
    processesOn: knownSetting(claim.processesOn),
  };
}

function tradeOut(trade: PendingTrade, teamKey: string, review: TradeReview) {
  const player = ({ playerKey, name }: { playerKey: string; name: string }) => ({
    playerKey,
    name,
  });
  const other = trade.proposer.teamKey === teamKey ? trade.receiver : trade.proposer;
  return {
    transactionKey: trade.transactionKey,
    status: trade.status,
    proposedAt: knownSetting(trade.proposedAt),
    youProposed: trade.proposer.teamKey === teamKey,
    otherTeam: { teamKey: other.teamKey, teamName: other.teamName },
    youGet: trade.players.filter((p) => p.to === teamKey).map(player),
    youGive: trade.players.filter((p) => p.from === teamKey).map(player),
    waitsOn: knownSetting(waitsOn(trade, teamKey, review)),
    reviewDays: knownSetting(trade.status === "accepted" ? review.days : null),
    userCanRespond: knownSetting(trade.userCanRespond),
    note: trade.note,
  };
}

/** `get_pending_moves`: the user's own waiver claims and pending trades, read only. */
export const getPendingMovesTool = defineTool({
  name: "get_pending_moves",
  title: "Get my pending waiver claims and trades",
  description:
    "The user's own team's moves that haven't gone through yet, in one league. Yahoo shows " +
    "pending moves only to the team's own manager, so another team's claims and trades are " +
    "never here. waiverClaims: per claim the player to add and the player to drop (null when " +
    "none), the FAAB bid, the claim's priority and processesOn, the date it processes. trades: " +
    "per trade whether the user proposed it, the other team, the players the user gets " +
    "(youGet) and gives (youGive), Yahoo's status (proposed: not answered yet; accepted: " +
    "agreed and in review), waitsOn (you, otherTeam, leagueVote or commissioner), " +
    "reviewDays for an accepted trade, and the proposer's note. Read only: this can't " +
    "accept, reject, cancel or change a move; the user does that in Yahoo. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
  },
  async run(input, context) {
    const { leagueKey } = await requireAgentLeague(context, input.leagueKey);
    const [teamKey, rules] = await Promise.all([
      findOwnTeamKey(context.leagues, leagueKey),
      getLeagueRules(context.storage, context.leagues, leagueKey),
    ]);
    const pending = await getPendingMoves(context.dailyStats(), leagueKey, teamKey);
    return withSource([pending.fetchedAt, rules.fetchedAt], {
      leagueKey,
      teamKey,
      waiverClaims: pending.waiverClaims.map(claimOut),
      trades: pending.trades.map((trade) => tradeOut(trade, teamKey, rules.tradeReview)),
    });
  },
});
