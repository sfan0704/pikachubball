import { z } from "zod";
import type { PendingMoves, PendingPlayer } from "../daily-stats-source";
import {
  fragments,
  indexed,
  parseYahoo,
  yahooFlag,
  yahooInteger,
  YahooResponseError,
} from "../yahoo-shapes";
import { entriesOf } from "./transactions-parser";

/*
 * D7 pending: `/league/{L}/transactions;types=waiver,pending_trade;team_key={T}`,
 * which Yahoo answers only for the signed-in user's own team. The trade fields
 * follow a published Yahoo response (a client library's test data); the waiver
 * fields follow Yahoo's guide and are optional until a recording with a
 * pending claim confirms them (FAN-187).
 */

const teamKey = z.string().min(1);

const waiverHeaderSchema = z.object({
  transaction_key: z.string().min(1),
  type: z.literal("waiver"),
  status: z.string().min(1),
  waiver_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  waiver_priority: yahooInteger.optional(),
  faab_bid: yahooInteger.optional(),
});

const tradeHeaderSchema = z.object({
  transaction_key: z.string().min(1),
  type: z.literal("pending_trade"),
  status: z.string().min(1),
  trader_team_key: teamKey,
  trader_team_name: z.string(),
  tradee_team_key: teamKey,
  tradee_team_name: z.string(),
  trade_proposed_time: yahooInteger.optional(),
  current_login_can_respond: yahooFlag.optional(),
  trade_note: z.string().optional(),
});

const moveSchema = z.object({
  type: z.enum(["add", "drop", "pending_trade"]),
  source_type: z.string(),
  source_team_key: teamKey.optional(),
  destination_type: z.string(),
  destination_team_key: teamKey.optional(),
});

const playerSchema = z.object({
  player: z.tuple([
    fragments(z.object({ player_key: z.string().min(1), name: z.object({ full: z.string() }) })),
    z.object({ transaction_data: z.union([z.tuple([moveSchema]), moveSchema]) }),
  ]),
});

const playersSchema = z.object({ players: indexed(playerSchema) });

type PlayerMove = PendingPlayer & z.infer<typeof moveSchema>;

function playersOf(part: unknown): PlayerMove[] {
  return parseYahoo(playersSchema, part).players.map(({ player: [identity, data] }) => {
    const move = Array.isArray(data.transaction_data)
      ? data.transaction_data[0]
      : data.transaction_data;
    return { playerKey: identity.player_key, name: identity.name.full, ...move };
  });
}

const identity = ({ playerKey, name }: PendingPlayer): PendingPlayer => ({ playerKey, name });

/** The team's claim, or null for a claim of another team; a claim must add one player. */
function toClaim(
  parts: readonly unknown[],
  team: string
): PendingMoves["waiverClaims"][number] | null {
  const header = parseYahoo(waiverHeaderSchema, parts[0]);
  const players = playersOf(parts[1]);
  const adds = players.filter((player) => player.type === "add");
  const add = adds[0];
  if (add === undefined || adds.length > 1) {
    throw new YahooResponseError(["players: a waiver claim adds exactly one player"]);
  }
  if (add.destination_team_key !== team) {
    return null;
  }
  const drop = players.find((player) => player.type === "drop");
  return {
    transactionKey: header.transaction_key,
    status: header.status,
    add: identity(add),
    drop: drop === undefined ? null : identity(drop),
    faabBid: header.faab_bid ?? null,
    priority: header.waiver_priority ?? null,
    processesOn: header.waiver_date ?? null,
  };
}

/** The team's trade, or null for a trade between two other teams. */
function toTrade(parts: readonly unknown[], team: string): PendingMoves["trades"][number] | null {
  const header = parseYahoo(tradeHeaderSchema, parts[0]);
  if (header.trader_team_key !== team && header.tradee_team_key !== team) {
    return null;
  }
  const players = playersOf(parts[1]).map((player) => ({
    ...identity(player),
    from: parseYahoo(teamKey, player.source_team_key),
    to: parseYahoo(teamKey, player.destination_team_key),
  }));
  return {
    transactionKey: header.transaction_key,
    status: header.status,
    proposedAt:
      header.trade_proposed_time === undefined
        ? null
        : new Date(header.trade_proposed_time * 1000).toISOString(),
    proposer: { teamKey: header.trader_team_key, teamName: header.trader_team_name },
    receiver: { teamKey: header.tradee_team_key, teamName: header.tradee_team_name },
    userCanRespond: header.current_login_can_respond ?? null,
    note: header.trade_note ?? null,
    players,
  };
}

const typeSchema = z.object({ type: z.string() });

/**
 * The team's waiver claims and pending trades. Yahoo already narrows the feed
 * to the user's own team; anything of another team is still left out, so a
 * wider feed can never show another team's pending moves. Entries of other
 * types are not pending moves and are left out too.
 */
export function parsePendingMoves(response: unknown, team: string): PendingMoves {
  const waiverClaims: PendingMoves["waiverClaims"][number][] = [];
  const trades: PendingMoves["trades"][number][] = [];
  for (const parts of entriesOf(response)) {
    const { type } = parseYahoo(typeSchema, parts[0]);
    const claim = type === "waiver" ? toClaim(parts, team) : null;
    const trade = type === "pending_trade" ? toTrade(parts, team) : null;
    if (claim !== null) {
      waiverClaims.push(claim);
    }
    if (trade !== null) {
      trades.push(trade);
    }
  }
  return { teamKey: team, waiverClaims, trades };
}
