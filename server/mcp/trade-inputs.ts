/**
 * The inputs only the report tool's trade section takes (FAN-238): checked for
 * shape here, before any Yahoo call. Who is on which team is checked by the
 * section, once it has read the rosters.
 */
import { z } from "zod";
import { playerKeySchema, teamKeySchema } from "../../shared/api/daily-stats-values";
import { ValidationError } from "../../shared/api/errors";
import { puntsSchema } from "./punted-categories";

/** The most players one team can send. */
const MAX_PLAYERS = 6;

const players = z.array(playerKeySchema).min(1).max(MAX_PLAYERS).optional();

/** The trade section's own inputs. They are optional here because the other sections refuse them. */
export const tradeInput = {
  otherTeamKey: teamKeySchema
    .optional()
    .describe("Section trade only, required: the other team, from get_standings (466.l.12345.t.4)"),
  give: players.describe(
    "Section trade only, required: player keys the user's team gives up, 1 to 6, from get_roster"
  ),
  get: players.describe(
    "Section trade only, required: player keys the user's team receives, 1 to 6, from get_roster with the other team's key"
  ),
  theirPunts: puntsSchema
    .optional()
    .describe(
      'Section trade only: the categories the other team punts, or "none". Leave it out when nobody told you; the result then counts every category for them'
    ),
  keeperPrices: z
    .array(
      z.object({
        playerKey: playerKeySchema,
        price: z.union([z.number().nonnegative(), z.string().trim().min(1).max(40)]),
      })
    )
    .min(1)
    .max(2 * MAX_PLAYERS)
    .optional()
    .describe(
      'Section trade only: what keeping a player in the trade costs (dollars, or a round such as "round 5"). Shown back beside the player, never scored, stored or logged'
    ),
};

/** The trade inputs as an agent sent them. */
type TradeInput = z.infer<z.ZodObject<typeof tradeInput>>;

/** A trade with everything the section needs. */
export interface AskedTrade {
  readonly otherTeamKey: string;
  readonly give: readonly string[];
  readonly get: readonly string[];
  /** Undefined when the agent wasn't told. */
  readonly theirPunts: z.infer<typeof puntsSchema> | undefined;
  readonly keeperPrices: ReadonlyMap<string, number | string>;
}

/** Refuses a list that names something twice, saying what. */
function refuseRepeats(keys: readonly string[], where: string): void {
  const repeated = keys.filter((key, index) => keys.indexOf(key) !== index);
  if (repeated.length > 0) {
    throw new ValidationError(`${[...new Set(repeated)].join(", ")} is in ${where} more than once`);
  }
}

/**
 * The trade to evaluate; null for the other sections, which refuse trade
 * inputs instead of ignoring them. No message here ever holds a keeper price.
 */
export function askedTrade(isTradeSection: boolean, input: TradeInput): AskedTrade | null {
  if (!isTradeSection) {
    const sent = Object.keys(tradeInput).filter(
      (name) => input[name as keyof TradeInput] !== undefined
    );
    if (sent.length > 0) {
      throw new ValidationError(`Only section "trade" takes ${sent.join(", ")}`);
    }
    return null;
  }
  const { otherTeamKey, give, get, theirPunts, keeperPrices = [] } = input;
  if (otherTeamKey === undefined || give === undefined || get === undefined) {
    throw new ValidationError(
      "Section trade needs otherTeamKey, give and get: the other team, the player keys the user " +
        "gives up and the ones they receive"
    );
  }
  const traded = [...give, ...get];
  refuseRepeats(traded, "the trade");
  const priced = keeperPrices.map(({ playerKey }) => playerKey);
  refuseRepeats(priced, "keeperPrices");
  const outside = priced.filter((playerKey) => !traded.includes(playerKey));
  if (outside.length > 0) {
    throw new ValidationError(
      `keeperPrices takes players in the trade only, not ${outside.join(", ")}`
    );
  }
  return {
    otherTeamKey,
    give,
    get,
    theirPunts,
    keeperPrices: new Map(keeperPrices.map(({ playerKey, price }) => [playerKey, price])),
  };
}
