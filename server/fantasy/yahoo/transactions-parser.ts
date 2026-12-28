import { z } from "zod";
import { fragments, indexed, parseYahoo, yahooInteger } from "../yahoo-shapes";
import type {
  NamedPlace,
  NamedTransaction,
  TransactionPage,
  Transactions,
} from "../daily-stats-source";

/*
 * D7: `/league/{L}/transactions;types=…[;team_key={T}]`. Yahoo
 * writes a player's `transaction_data` as a list for adds and trades but as one
 * object for drops (FAN-96), keeps vetoed trades in the feed, and lists the
 * moves newest first.
 */

type Transaction = NamedTransaction;
type Place = NamedPlace;

const SUCCESSFUL = "successful";

const KIND_BY_TYPE = {
  add: "add",
  drop: "drop",
  "add/drop": "addDrop",
  trade: "trade",
} as const;

const headerSchema = z.object({
  transaction_key: z.string().min(1),
  type: z.string(),
  status: z.string(),
  timestamp: yahooInteger,
  faab_bid: yahooInteger.optional(),
});

const placeTypeSchema = z.enum(["freeagents", "waivers", "team"]);

const moveDataSchema = z.object({
  type: z.enum(["add", "drop", "trade"]),
  source_type: placeTypeSchema,
  source_team_key: z.string().optional(),
  source_team_name: z.string().optional(),
  destination_type: placeTypeSchema,
  destination_team_key: z.string().optional(),
  destination_team_name: z.string().optional(),
});

const playerMoveSchema = z.object({
  player: z.tuple([
    fragments(z.object({ player_key: z.string().min(1), name: z.object({ full: z.string() }) })),
    z.object({
      transaction_data: z.union([z.tuple([moveDataSchema]), moveDataSchema]),
    }),
  ]),
});

const playersSchema = z.object({ players: indexed(playerMoveSchema) });

/** Yahoo writes an empty collection as `[]` rather than `{"count": 0}`. */
const collection = <T extends z.ZodTypeAny>(item: T) =>
  z.union([z.tuple([]).transform((): z.infer<T>[] => []), indexed(item)]);

const responseSchema = z.object({
  fantasy_content: z.object({
    league: z.tuple([
      z.unknown(),
      z.object({
        transactions: collection(z.object({ transaction: z.array(z.unknown()).min(1) })),
      }),
    ]),
  }),
});

const teamSchema = z.object({ teamKey: z.string().min(1), teamName: z.string() });

function toPlace(
  type: z.infer<typeof placeTypeSchema>,
  team: { teamKey: string | undefined; teamName: string | undefined }
): Place {
  if (type === "freeagents") {
    return { kind: "freeAgents" };
  }
  if (type === "waivers") {
    return { kind: "waivers" };
  }
  return { kind: "team", ...parseYahoo(teamSchema, team) };
}

function toPlayerMove(entry: z.infer<typeof playerMoveSchema>): Transaction["players"][number] {
  const [identity, { transaction_data: data }] = entry.player;
  const move = Array.isArray(data) ? data[0] : data;
  return {
    playerKey: identity.player_key,
    name: identity.name.full,
    move: move.type,
    from: toPlace(move.source_type, {
      teamKey: move.source_team_key,
      teamName: move.source_team_name,
    }),
    to: toPlace(move.destination_type, {
      teamKey: move.destination_team_key,
      teamName: move.destination_team_name,
    }),
  };
}

/** A successful add, drop or trade; null for a move that didn't happen (vetoed, pending). */
function toTransaction(parts: readonly unknown[]): Transaction | null {
  const header = parseYahoo(headerSchema, parts[0]);
  if (header.status !== SUCCESSFUL) {
    return null;
  }
  const kind = parseYahoo(z.enum(["add", "drop", "add/drop", "trade"]), header.type);
  const { players } = parseYahoo(playersSchema, parts[1]);
  return {
    transactionKey: header.transaction_key,
    kind: KIND_BY_TYPE[kind],
    at: new Date(header.timestamp * 1000).toISOString(),
    waiverBid: header.faab_bid ?? null,
    players: players.map(toPlayerMove),
  };
}

function involves(transaction: Transaction, teamKey: string): boolean {
  return transaction.players.some(({ from, to }) =>
    [from, to].some((place) => place.kind === "team" && place.teamKey === teamKey)
  );
}

/** The feed's entries, as Yahoo lists them: each entry's header first, then its players. */
export function entriesOf(response: unknown): readonly unknown[][] {
  const [, { transactions }] = parseYahoo(responseSchema, response).fantasy_content.league;
  return transactions.map(({ transaction }) => transaction);
}

/** The successful moves among the entries, of the team when one is given, newest first. */
function successfulMoves(entries: readonly unknown[][], teamKey: string | null): Transaction[] {
  return entries
    .map(toTransaction)
    .filter(
      (move): move is Transaction => move !== null && (teamKey === null || involves(move, teamKey))
    )
    .sort((newer, older) => Date.parse(older.at) - Date.parse(newer.at));
}

/** A place as the browser's dataset gives it: the team's key, without its name. */
function withoutName(
  place: Place
): Transactions["transactions"][number]["players"][number]["from"] {
  return place.kind === "team" ? { kind: "team", teamKey: place.teamKey } : place;
}

/**
 * The team's successful moves, newest first. Yahoo already narrows the feed to
 * the team (FAN-102); moves of other teams are still left out so a wider feed
 * can never credit the team with another team's players.
 */
export function parseTransactions(response: unknown, teamKey: string): Transactions {
  const moves = successfulMoves(entriesOf(response), teamKey).map(({ players, ...move }) => ({
    ...move,
    players: players.map(({ playerKey, move: kind, from, to }) => ({
      playerKey,
      move: kind,
      from: withoutName(from),
      to: withoutName(to),
    })),
  }));
  return { teamKey, transactions: moves };
}

/**
 * One page of the feed: the entries from `start` to `start + size` of the
 * newest `start + size` Yahoo returned (all of them when Yahoo ignores the
 * count), keeping the successful moves of the team when one is given. Yahoo
 * has more when it returned more entries than the page ends at, or exactly as
 * many as it was asked for.
 */
export function parseTransactionPage(
  response: unknown,
  page: { teamKey: string | null; start: number; size: number }
): TransactionPage {
  const entries = entriesOf(response);
  const end = page.start + page.size;
  return {
    start: page.start,
    nextStart: entries.length >= end ? end : null,
    transactions: successfulMoves(entries.slice(page.start, end), page.teamKey),
  };
}
