import type { ReportSectionName } from "@shared/api/daily-report";
import type { PlayerListQuery, StatPeriod } from "@shared/api/daily-stats";
import type { LeagueScope } from "@shared/api/league-scope";

const league = (leagueKey: string) => ["leagues", leagueKey] as const;
const team = (leagueKey: string, teamKey: string) =>
  [...league(leagueKey), "teams", teamKey] as const;

/** The same players in any order are the same request. */
const playerList = (players: readonly string[]) => [...players].sort().join(",");

/** One key per kind of server data, mirroring the API paths, so invalidating a prefix covers what hangs under it. */
export const queryKeys = {
  me: ["me"] as const,
  agents: ["me", "agents"] as const,
  admin: ["admin"] as const,
  adminPeople: (leagueKey: string | null) => ["admin", "people", leagueKey ?? ""] as const,
  adminActivity: ["admin", "activity"] as const,
  authorization: (authorizationId: string) => ["oauth", "authorizations", authorizationId] as const,
  leagues: ["leagues"] as const,
  leagueScopes: (leagueKey: string) => [...league(leagueKey), "scope"] as const,
  leagueScope: (leagueKey: string, scope: LeagueScope) =>
    [...league(leagueKey), "scope", String(scope)] as const,
  teamDay: (leagueKey: string, teamKey: string, date: string) =>
    [...team(leagueKey, teamKey), "days", date] as const,
  teamDays: (leagueKey: string, teamKey: string, from: string, to: string) =>
    [...team(leagueKey, teamKey), "days", "range", from, to] as const,
  gameLogs: (leagueKey: string, players: readonly string[]) =>
    [...league(leagueKey), "games", playerList(players)] as const,
  playerStats: (leagueKey: string, period: StatPeriod, players: readonly string[]) =>
    [...league(leagueKey), "player-stats", period, playerList(players)] as const,
  players: (leagueKey: string, query: PlayerListQuery) =>
    [
      ...league(leagueKey),
      "players",
      query.status,
      query.sort,
      query.position ?? "",
      query.search ?? "",
      query.start,
    ] as const,
  schedule: (leagueKey: string) => [...league(leagueKey), "schedule"] as const,
  transactions: (leagueKey: string, teamKey: string) =>
    [...team(leagueKey, teamKey), "transactions"] as const,
  punts: (leagueKey: string, teamKey: string) => [...team(leagueKey, teamKey), "punts"] as const,
  dailyReport: (
    leagueKey: string,
    teamKey: string,
    section: ReportSectionName,
    punts: readonly string[]
  ) => [...team(leagueKey, teamKey), "report", section, [...punts].sort().join(",")] as const,
  draft: (leagueKey: string) => [...league(leagueKey), "draft"] as const,
  weeks: (leagueKey: string) => [...league(leagueKey), "weeks"] as const,
};

/** Whether a key is a game-log key from `queryKeys.gameLogs`, which the live signal reads. */
export function isGameLogsKey(key: readonly unknown[]): boolean {
  return key.length === 4 && key[0] === "leagues" && key[2] === "games";
}
