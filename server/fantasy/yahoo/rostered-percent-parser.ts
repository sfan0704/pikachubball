import { z } from "zod";
import { playerKeySchema } from "../../../shared/api/daily-stats-values";
import type { RosteredPercents } from "../daily-stats-source";
import { fragments, indexed, leagueSection, parseYahoo } from "../yahoo-shapes";
import { percentOwned } from "./player-list-parser";

/*
 * D12: `/league/{L}/players;player_keys=…/percent_owned`, shape as recorded in
 * FAN-95: each player's property fragments, then `{ percent_owned }`.
 */

type RosteredPlayer = RosteredPercents["players"][number];

const rosteredPlayer = z
  .object({
    player: fragments(z.object({ player_key: playerKeySchema, percent_owned: percentOwned })),
  })
  .transform(({ player }): RosteredPlayer => ({
    playerKey: player.player_key,
    percent: player.percent_owned.percent,
  }));

const leaguePlayers = z.object({
  fantasy_content: z.object({ league: z.array(z.unknown()) }),
});

/** Each player's rostered percentage from a league players body, in Yahoo's order. */
export function parseRosteredPercents(body: unknown): RosteredPlayer[] {
  const { league } = parseYahoo(leaguePlayers, body).fantasy_content;
  return parseYahoo(indexed(rosteredPlayer), leagueSection(league, "players"));
}
