import {
  countedSeason,
  countedWeek,
  isWeekInProgress,
  luckSteps,
  officialWeekRecords,
  winPercentageRanks,
  type AllPlayTable,
  type CountedPeriod,
  type LeagueWeek,
  type TeamRecord,
  type TeamTable,
} from "@shared/domain";
import type { StandingsSort } from "@/features/league/league-board-state";
import { UNAVAILABLE } from "@/features/league/categories";
import { countedTeamCount, rankTone, teamValues, type RankTone } from "./league-board-model";

/** One team in the Standings table. */
export interface StandingsRow {
  readonly teamKey: string;
  readonly teamName: string;
  readonly isMine: boolean;
  /** The official place, by record win % (a tie counts as half); null without a record. */
  readonly rank: number | null;
  readonly tone: RankTone;
  /** The official category record as W–L–T. */
  readonly record: string;
  /** The place by all-play win %; null until all-play is known or when the team has none. */
  readonly allPlayRank: number | null;
  readonly allPlayTone: RankTone;
  /** The place by per-game all-play win %; null until all-play is known or when the team has none. */
  readonly perGameRank: number | null;
  readonly perGameTone: RankTone;
  /** Real category wins minus the wins all-play expects; null when either side is unknown. */
  readonly luck: number | null;
  /** Whether a week view skipped this team (it sat players): no all-play, per game or luck that week. */
  readonly skipped: boolean;
}

/** A record as W–L–T; unavailable when there is none. */
export function recordText(record: TeamRecord | undefined): string {
  return record === undefined ? UNAVAILABLE : `${record.wins}–${record.losses}–${record.ties}`;
}

/**
 * Each team's official category record for the table's period: Yahoo's
 * standings for the season, or the week's results against the real opponent.
 * Teams without one (no standings, a bye) are left out.
 */
export function officialRecords(table: TeamTable): Readonly<Record<string, TeamRecord>> {
  if (table.scope.kind === "week") {
    return officialWeekRecords(table.settings.categories, teamValues(table), table.pairings);
  }
  return Object.fromEntries(
    table.teams.flatMap((team) => (team.record === null ? [] : [[team.teamKey, team.record]]))
  );
}

/** A week's table as the luck maths reads it. */
function leagueWeek(table: TeamTable): LeagueWeek {
  if (table.scope.kind !== "week") {
    throw new Error("A league week needs a week table");
  }
  return {
    week: table.scope.week,
    inProgress: isWeekInProgress(table),
    categories: table.settings.categories,
    teams: table.teams.map((team) => ({
      teamKey: team.teamKey,
      values: team.categoryValues,
      games: team.games,
    })),
    pairings: table.pairings,
  };
}

/** One week's all-play and luck records from that week's table, skipped teams left out. */
export function weekPeriod(table: TeamTable): CountedPeriod {
  return countedWeek(leagueWeek(table));
}

/**
 * The season's all-play and luck records: every week's table played out
 * without its skipped teams, then added up (method A), against Yahoo's
 * season record less the finished weeks each team was skipped in.
 */
export function seasonPeriod(season: TeamTable, weeks: readonly TeamTable[]): CountedPeriod {
  return countedSeason(weeks.map(leagueWeek), officialRecords(season));
}

/** Whether the team was skipped in the week a week view shows. */
export function skippedThisWeek(
  table: TeamTable,
  period: CountedPeriod | null,
  teamKey: string
): boolean {
  return table.scope.kind === "week" && (period?.skippedWeeks[teamKey]?.length ?? 0) > 0;
}

function allPlayRanks(allPlay: AllPlayTable | null): Readonly<Record<string, number | null>> {
  if (allPlay === null) {
    return {};
  }
  return winPercentageRanks(
    Object.fromEntries(Object.entries(allPlay).map(([teamKey, record]) => [teamKey, record.total]))
  );
}

function luckOf(period: CountedPeriod | null, teamKey: string): number | null {
  const official = period?.countedRecords[teamKey];
  const strength = period?.allPlay[teamKey];
  if (official === undefined || strength === undefined) {
    return null;
  }
  return luckSteps(official, strength.total)?.luck ?? null;
}

/** Lower is better for ranks; higher is better for luck. Unknown values always go last. */
function sortValue(row: StandingsRow, sort: StandingsSort): number {
  const value = {
    record: row.rank,
    "all-play": row.allPlayRank,
    "per-game": row.perGameRank,
    luck: row.luck,
  }[sort];
  if (value === null) {
    return Number.POSITIVE_INFINITY;
  }
  return sort === "luck" ? -value : value;
}

/** Sorting by all-play, per game or luck puts skipped teams after every other team. */
function skippedLast(row: StandingsRow, sort: StandingsSort): number {
  return row.skipped && sort !== "record" ? 1 : 0;
}

/**
 * The Standings table: every team with its official place and record, its
 * all-play and per-game places and its luck, ordered by the chosen column. Ties keep the
 * official order, then Yahoo's team order. Pass a null period while all-play loads.
 */
export function standingsRows(
  table: TeamTable,
  myTeamKey: string,
  period: CountedPeriod | null,
  sort: StandingsSort
): StandingsRow[] {
  const count = table.teams.length;
  const allPlayCount = countedTeamCount(table);
  const official = officialRecords(table);
  const ranks = winPercentageRanks(official);
  const apRanks = allPlayRanks(period?.allPlay ?? null);
  const pgRanks = allPlayRanks(period?.perGameAllPlay ?? null);
  const rows = table.teams.map((team) => {
    const rank = ranks[team.teamKey] ?? null;
    const allPlayRank = apRanks[team.teamKey] ?? null;
    const perGameRank = pgRanks[team.teamKey] ?? null;
    return {
      teamKey: team.teamKey,
      teamName: team.teamName,
      isMine: team.teamKey === myTeamKey,
      rank,
      tone: rankTone(rank, count),
      record: recordText(official[team.teamKey]),
      allPlayRank,
      allPlayTone: rankTone(allPlayRank, allPlayCount),
      perGameRank,
      perGameTone: rankTone(perGameRank, allPlayCount),
      luck: luckOf(period, team.teamKey),
      skipped: skippedThisWeek(table, period, team.teamKey),
    };
  });
  return rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        skippedLast(a.row, sort) - skippedLast(b.row, sort) ||
        sortValue(a.row, sort) - sortValue(b.row, sort) ||
        sortValue(a.row, "record") - sortValue(b.row, "record") ||
        a.index - b.index
    )
    .map(({ row }) => row);
}

/** Luck to one decimal with its sign ("+2.3", "−1.0"), and a plain "0" when it rounds to nothing. */
export function luckText(luck: number): string {
  const rounded = Math.round(luck * 10) / 10;
  if (rounded === 0) {
    return "0";
  }
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toFixed(1)}`;
}

/** A place as an ordinal: 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st. */
export function ordinal(place: number): string {
  const teen = place % 100 >= 11 && place % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th");
  return `${place}${suffix}`;
}
