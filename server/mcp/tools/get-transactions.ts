import { z } from "zod";
import { dateSchema, leagueKeySchema, teamKeySchema } from "../../../shared/api/daily-stats-values";
import { nbaDateOf } from "../../../shared/domain";
import type { TransactionTypes } from "../../fantasy/daily-stats-source";
import { getTransactionPage } from "../../services/daily-stats-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { withSource } from "../tool-values";

type NamedTransaction = Awaited<ReturnType<typeof getTransactionPage>>["transactions"][number];
type NamedPlace = NamedTransaction["players"][number]["from"];
type Move = NamedTransaction["players"][number]["move"];

const input = {
  leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
  teamKey: teamKeySchema
    .optional()
    .describe("Only this team's moves; the whole league's when left out"),
  types: z
    .array(z.enum(["add", "drop", "trade"]))
    .min(1)
    .optional()
    .describe(
      "Only moves with a player added, dropped or traded; an add/drop counts as both. " +
        "Pass the same types with page"
    ),
  since: dateSchema.optional().describe("Only moves on or after this US Eastern date, YYYY-MM-DD"),
  page: z
    .string()
    .regex(/^\d+$/, "must be a nextPage value from an earlier call")
    .optional()
    .describe("nextPage from the previous call, for the 25 moves before them"),
};

const TYPE_NAMES = { add: "add", drop: "drop", addDrop: "add/drop", trade: "trade" } as const;

function placeOut(place: NamedPlace) {
  return place.kind === "team"
    ? { kind: "team", teamKey: place.teamKey, teamName: place.teamName }
    : { kind: place.kind };
}

/** One move as agents read it; the FAAB bid sits on the player claimed from waivers. */
function transactionOut(transaction: NamedTransaction) {
  return {
    transactionKey: transaction.transactionKey,
    type: TYPE_NAMES[transaction.kind],
    at: transaction.at,
    date: nbaDateOf(Date.parse(transaction.at)),
    players: transaction.players.map((player) => ({
      playerKey: player.playerKey,
      name: player.name,
      move: player.move,
      from: placeOut(player.from),
      to: placeOut(player.to),
      ...(player.move === "add" && player.from.kind === "waivers"
        ? { faabBid: transaction.waiverBid }
        : {}),
    })),
  };
}

/**
 * The narrowest Yahoo feed that holds every move the agent asked for: trades
 * alone, or adds and drops (Yahoo's add/drop feed keeps add/drops) without
 * trades. The tool still filters each page, so a wider feed changes nothing.
 */
function feedFor(types: readonly Move[] | undefined): TransactionTypes {
  if (types === undefined) {
    return "all";
  }
  if (types.every((type) => type === "trade")) {
    return "trades";
  }
  return types.includes("trade") ? "all" : "addsAndDrops";
}

function matches(
  transaction: NamedTransaction,
  types: readonly Move[] | undefined,
  since: string | undefined
): boolean {
  const typeFits =
    types === undefined || transaction.players.some((player) => types.includes(player.move));
  return typeFits && (since === undefined || nbaDateOf(Date.parse(transaction.at)) >= since);
}

/** `get_transactions`: the league's successful adds, drops and trades, newest first. */
export const getTransactionsTool = defineTool({
  name: "get_transactions",
  title: "Get the league's transactions",
  description:
    "The league's successful adds, drops, add/drops and trades, newest first, as Yahoo's " +
    "transaction log has them (vetoed and pending moves are left out). Each has its " +
    "transactionKey, type, time (at, ISO UTC) and US Eastern date, and per player: playerKey, " +
    "name, move (add, drop or trade), from and to (a team with its teamKey and name, " +
    "freeAgents or waivers), and on a player claimed from waivers the FAAB bid (faabBid, null " +
    "when Yahoo recorded none). One call reads the 25 most recent moves of the whole league, " +
    "or of teamKey's team; pass nextPage back as page for the 25 before them, back to the " +
    "start of the season. nextPage is null when there are no older moves, or none on or after " +
    'since. types is applied at Yahoo, so types ["trade"] pages through trades only; pass ' +
    "the same types with page. since only filters the page read, and with adds or drops in " +
    "types a page can still come back with fewer than 25 moves, or none, while nextPage " +
    "still has more. " +
    AGENT_RULES,
  input,
  async run(search, context) {
    const checked = await requireAgentLeague(context, search.leagueKey, search.teamKey);
    const start = search.page === undefined ? 0 : Number(search.page);
    const page = await getTransactionPage(context.dailyStats(), checked.leagueKey, {
      teamKey: checked.teamKey,
      types: feedFor(search.types),
      start,
    });
    const oldest = page.transactions.at(-1);
    const olderMayFit =
      search.since === undefined ||
      oldest === undefined ||
      nbaDateOf(Date.parse(oldest.at)) >= search.since;
    return withSource([page.fetchedAt], {
      leagueKey: checked.leagueKey,
      teamKey: checked.teamKey,
      transactions: page.transactions
        .filter((transaction) => matches(transaction, search.types, search.since))
        .map(transactionOut),
      nextPage: page.nextStart !== null && olderMayFit ? String(page.nextStart) : null,
    });
  },
});
