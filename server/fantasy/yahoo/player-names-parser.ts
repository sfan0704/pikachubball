import { z } from "zod";
import { playerKeySchema } from "../../../shared/api/daily-stats-values";
import type { PlayerNames } from "../daily-stats-source";
import { fragments, indexed, leagueSection, parseYahoo } from "../yahoo-shapes";

/*
 * `/league/{L}/players;player_keys=…`: each player is a list whose first item
 * is its property fragments. Only the key and full name are read, so the same
 * parser takes a body with extra sections (such as `out=game_log`).
 */

type NamedPlayer = PlayerNames["players"][number];

const namedPlayerSchema = z
  .object({
    player: z
      .array(z.unknown())
      .min(1)
      .transform(([identity]) => identity)
      .pipe(
        fragments(
          z.object({ player_key: playerKeySchema, name: z.object({ full: z.string().min(1) }) })
        )
      ),
  })
  .transform(({ player }): NamedPlayer => ({
    playerKey: player.player_key,
    name: player.name.full,
  }));

const leaguePlayersSchema = z.object({
  fantasy_content: z.object({ league: z.array(z.unknown()) }),
});

/** Each player's key and name from a league players body, in Yahoo's order. */
export function parsePlayerNames(body: unknown): NamedPlayer[] {
  const { league } = parseYahoo(leaguePlayersSchema, body).fantasy_content;
  return parseYahoo(indexed(namedPlayerSchema), leagueSection(league, "players"));
}
