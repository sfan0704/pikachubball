/**
 * Which NBA slate a projections file is for. Basketball Monster's daily file
 * has no date column, and it can still show last night's games after midnight
 * or tomorrow's in the evening, so the fetch time alone can't date it. Its
 * games can: the team and opponent of each row, matched against the NBA
 * schedule.
 */
import { addDays, nbaDateOf } from "./nba-date";

/** One row's game: the player's NBA team and its opponent, in Yahoo's spelling. */
export interface SlateMatchup {
  readonly team: string;
  readonly opponent: string;
}

/** One NBA team's games, from its own side, as Yahoo's schedule (D6) or game logs (D3) list them. */
export interface TeamGameDates {
  readonly nbaTeam: string;
  readonly games: readonly { readonly date: string; readonly opponent: string }[];
}

/**
 * The slate's US Eastern date, or null with why: `no-games` when the file has
 * no rows, `no-match` when no nearby date has all its games, `ambiguous` when
 * more than one does (the same pairings on consecutive days).
 */
export type SlateDate =
  | { readonly date: string }
  | { readonly date: null; readonly reason: "no-games" | "no-match" | "ambiguous" };

/** A game named the same way from either team's side. */
function pairingOf(team: string, opponent: string): string {
  return [team, opponent].sort().join("|");
}

/** Each date's pairings, from every team's games. */
function pairingsByDate(schedule: readonly TeamGameDates[]): Map<string, Set<string>> {
  const byDate = new Map<string, Set<string>>();
  for (const { nbaTeam, games } of schedule) {
    for (const { date, opponent } of games) {
      const pairings = byDate.get(date) ?? new Set<string>();
      pairings.add(pairingOf(nbaTeam, opponent));
      byDate.set(date, pairings);
    }
  }
  return byDate;
}

/**
 * The date of the slate a file fetched at `fetchedAt` (epoch ms) is for: the
 * one date from the day before to the day after the fetch's Eastern date
 * whose games include every pairing in the file. A pairing whose teams the
 * schedule doesn't list at all (a schedule can leave out teams no manager
 * rosters) can't count against a date, but at least one pairing must be found.
 */
export function slateDateOf(
  fetchedAt: number,
  matchups: readonly SlateMatchup[],
  schedule: readonly TeamGameDates[]
): SlateDate {
  if (matchups.length === 0) {
    return { date: null, reason: "no-games" };
  }
  const listed = new Set(
    schedule.flatMap(({ nbaTeam, games }) => [nbaTeam, ...games.map((game) => game.opponent)])
  );
  const pairings = new Set(
    matchups
      .filter(({ team, opponent }) => listed.has(team) || listed.has(opponent))
      .map(({ team, opponent }) => pairingOf(team, opponent))
  );
  if (pairings.size === 0) {
    return { date: null, reason: "no-match" };
  }
  const byDate = pairingsByDate(schedule);
  const fetchDate = nbaDateOf(fetchedAt);
  const matching = [-1, 0, 1]
    .map((days) => addDays(fetchDate, days))
    .filter((date) => [...pairings].every((pairing) => byDate.get(date)?.has(pairing) === true));
  const [only, ...others] = matching;
  if (only === undefined) {
    return { date: null, reason: "no-match" };
  }
  return others.length === 0 ? { date: only } : { date: null, reason: "ambiguous" };
}
