/**
 * The stand-in's answers about the signed-in Yahoo user: their teams and
 * leagues, which agents' `list_leagues` and own-team lookups read. Each seeded
 * manager has one team in the recorded league; the access token the local
 * seed stores names the manager, and any other token (a refreshed one, or a
 * test's) reads as the first manager.
 */
import { SEED_LEAGUE_KEY, seedUser, seedUsers } from "./seed-users";

type Json = Record<string, unknown>;

const USER_GAMES = /^\/fantasy\/v2\/users;use_login=1\/games;game_codes=nba\/(teams|leagues)$/;

/** The recorded league's game (2025-26) as Yahoo describes it. */
const GAME = { game_key: "466", season: "2025", is_game_over: 0, is_offseason: 0 };

/** The recorded league, as its season fixture describes it. */
const LEAGUE = {
  league_key: SEED_LEAGUE_KEY,
  name: "Test League",
  draft_status: "postdraft",
  start_date: "2025-10-21",
  current_week: 8,
  end_week: 22,
};

function teamKeyFor(authorization: string | undefined): string {
  const key = /^Bearer local-access-(\w+)$/.exec(authorization ?? "")?.[1];
  return (seedUser(key) ?? seedUsers()[0]).teamKey;
}

function userGames(games: Json): Json {
  return {
    fantasy_content: {
      users: {
        0: {
          user: [{ guid: "standin-guid" }, { games: { 0: { game: [GAME, games] }, count: 1 } }],
        },
        count: 1,
      },
    },
  };
}

/** The body for a request about the signed-in user, or null when the path asks something else. */
export function userBody(path: string, authorization: string | undefined): Json | null {
  const kind = USER_GAMES.exec(path)?.[1];
  if (kind === "teams") {
    const team = { team: [[{ team_key: teamKeyFor(authorization) }]] };
    return userGames({ teams: { 0: team, count: 1 } });
  }
  if (kind === "leagues") {
    return userGames({ leagues: { 0: { league: [LEAGUE] }, count: 1 } });
  }
  return null;
}
