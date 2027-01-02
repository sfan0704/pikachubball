import { ValidationError } from "../../shared/api/errors";
import { mapYahooRefusal } from "./yahoo/yahoo-request-policy";

/** Anything that can make an authenticated Yahoo Fantasy GET and return its JSON. */
export interface YahooRequester {
  get(endpoint: string): Promise<unknown>;
}

/** The Yahoo calls behind the data source, one request each. Settings arrive with the stats. */
export interface LeagueResources {
  /** `/users;use_login=1/games;game_codes=nba/teams` */
  getUserTeams(): Promise<unknown>;
  /** `/users;use_login=1/games;game_codes=nba/leagues` */
  getUserLeagues(): Promise<unknown>;
  /** `/league/{key};out=settings,standings` */
  getSeasonStandings(leagueKey: string): Promise<unknown>;
  /** `/league/{key};out=settings,scoreboard` */
  getCurrentWeekScoreboard(leagueKey: string): Promise<unknown>;
  /** `/league/{key};out=settings/scoreboard;week={n}` */
  getPastWeekScoreboard(leagueKey: string, week: number): Promise<unknown>;
}

const LEAGUE_KEY = /^\d+\.l\.\d+$/;

/** Rejects anything that isn't a Yahoo league key before it reaches a URL. */
function checkedLeagueKey(leagueKey: string): string {
  if (!LEAGUE_KEY.test(leagueKey)) {
    throw new ValidationError("Invalid league key");
  }
  return leagueKey;
}

/**
 * League resources over a lazily created Yahoo requester. A Yahoo 4xx refusal
 * becomes its app error here, at the shared boundary, so every route and tool
 * reading through these resources answers the same code; anything else (a dead
 * grant, rate limiting, storage failing while the requester is built) passes
 * through as it is.
 */
export class YahooLeagueResources implements LeagueResources {
  constructor(private readonly requester: () => Promise<YahooRequester>) {}

  getUserTeams(): Promise<unknown> {
    return this.get("/users;use_login=1/games;game_codes=nba/teams");
  }

  getUserLeagues(): Promise<unknown> {
    return this.get("/users;use_login=1/games;game_codes=nba/leagues");
  }

  async getSeasonStandings(leagueKey: string): Promise<unknown> {
    return this.get(`/league/${checkedLeagueKey(leagueKey)};out=settings,standings`);
  }

  async getCurrentWeekScoreboard(leagueKey: string): Promise<unknown> {
    return this.get(`/league/${checkedLeagueKey(leagueKey)};out=settings,scoreboard`);
  }

  async getPastWeekScoreboard(leagueKey: string, week: number): Promise<unknown> {
    if (!Number.isInteger(week) || week < 1) {
      throw new ValidationError("Invalid week");
    }
    return this.get(`/league/${checkedLeagueKey(leagueKey)};out=settings/scoreboard;week=${week}`);
  }

  private async get(endpoint: string): Promise<unknown> {
    const requester = await this.requester();
    try {
      return await requester.get(endpoint);
    } catch (error) {
      throw mapYahooRefusal(error) ?? error;
    }
  }
}
