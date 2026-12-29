import { z } from "zod";
import { leagueKeySchema } from "../../../shared/api/daily-stats-values";
import type { LeagueScope } from "../../../shared/api/league-scope";
import {
  countedCategoryRanks,
  luckSteps,
  officialRecords,
  seasonPeriod,
  seasonWeekScopes,
  weekPeriod,
  winPercentageRanks,
  type AllPlayTable,
  type CategoryRanks,
  type CountedPeriod,
  type TeamRow,
  type TeamTable,
} from "../../../shared/domain";
import { getLeagueScope } from "../../services/league-scope-service";
import { findOwnTeamKey } from "../../services/leagues-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import { categoriesOut, knownValue, withSource } from "../tool-values";

/** The table and its all-play period: the season adds up every week's table so far. */
async function tableAndPeriod(
  { storage, leagues }: ToolContext,
  leagueKey: string,
  scope: LeagueScope
): Promise<{ table: TeamTable; period: CountedPeriod; fetchedAt: string[] }> {
  const table = await getLeagueScope(storage, leagues, leagueKey, scope);
  if (table.scope.kind === "week") {
    return { table, period: weekPeriod(table), fetchedAt: [table.fetchedAt] };
  }
  const weeks = await Promise.all(
    seasonWeekScopes(table.settings).map((week) =>
      getLeagueScope(storage, leagues, leagueKey, week)
    )
  );
  return {
    table,
    period: seasonPeriod(table, weeks),
    fetchedAt: [table.fetchedAt, ...weeks.map((week) => week.fetchedAt)],
  };
}

function placesOf(allPlay: AllPlayTable) {
  return winPercentageRanks(
    Object.fromEntries(Object.entries(allPlay).map(([teamKey, record]) => [teamKey, record.total]))
  );
}

/** A team's luck to two decimals; null when its counted record or all-play is unknown. */
function luckOf(period: CountedPeriod, teamKey: string): number | null {
  const counted = period.countedRecords[teamKey];
  const allPlay = period.allPlay[teamKey];
  const luck = counted && allPlay ? luckSteps(counted, allPlay.total)?.luck : undefined;
  return luck === undefined ? null : Math.round(luck * 100) / 100;
}

/** Each category's total and the team's rank in it. */
function categoryCells(table: TeamTable, team: TeamRow, ranks: CategoryRanks) {
  return Object.fromEntries(
    table.settings.categories.map((category) => [
      category.statId,
      {
        ...knownValue(team.categoryValues[category.statId]),
        rank: ranks[team.teamKey]?.[category.statId] ?? null,
      },
    ])
  );
}

/** Every team's row, best official place first: manager, place and record, all-play, per-game place, luck and category ranks. */
function standingsRows(table: TeamTable, period: CountedPeriod, ownTeamKey: string) {
  const official = officialRecords(table);
  const places = winPercentageRanks(official);
  const allPlayPlaces = placesOf(period.allPlay);
  const perGamePlaces = placesOf(period.perGameAllPlay);
  const ranks = countedCategoryRanks(table);
  const rows = table.teams.map((team) => {
    const allPlay = period.allPlay[team.teamKey];
    return {
      teamKey: team.teamKey,
      teamName: team.teamName,
      managerName: team.managerName,
      isYours: team.teamKey === ownTeamKey,
      place: places[team.teamKey] ?? null,
      record: official[team.teamKey] ?? null,
      allPlay: allPlay
        ? { record: allPlay.total, place: allPlayPlaces[team.teamKey] ?? null }
        : null,
      perGamePlace: perGamePlaces[team.teamKey] ?? null,
      luck: luckOf(period, team.teamKey),
      skippedWeeks: period.skippedWeeks[team.teamKey] ?? [],
      categories: categoryCells(table, team, ranks),
    };
  });
  const order = (place: number | null) => place ?? Number.POSITIVE_INFINITY;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => order(a.row.place) - order(b.row.place) || a.index - b.index)
    .map(({ row }) => row);
}

/** `get_standings`: the League screen's standings for the season, this week or a past week. */
export const getStandingsTool = defineTool({
  name: "get_standings",
  title: "Get league standings, all-play and luck",
  description:
    "League standings for scope season, current (this week) or a week number. Per team, best " +
    "official place first: the manager's Yahoo nickname (managerName, null when the manager " +
    "hides it), official place and W-L-T category record, all-play record (every " +
    "team against every other team each week, by category) and its place, per-game place " +
    "(counting stats per game played), luck (official category wins minus what all-play " +
    "expects; positive is lucky), and each category's total and rank. A team that started " +
    "far fewer games than the league that week (under 70% of the median) has the week in " +
    "skippedWeeks and is left out of all-play, per-game and luck for it. The season reads " +
    "every week so far, so it is slower. A week number gives that past (or current) week " +
    "alone: its official results, all-play, luck, and each category's total and rank. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
    scope: z
      .union([z.enum(["season", "current"]), z.number().int().positive().max(52)])
      .default("season")
      .describe("season, current, or a week number for that week alone"),
  },
  async run(input, context) {
    const checked = await requireAgentLeague(context, input.leagueKey);
    const [{ table, period, fetchedAt }, ownTeamKey] = await Promise.all([
      tableAndPeriod(context, checked.leagueKey, input.scope),
      findOwnTeamKey(context.leagues, checked.leagueKey),
    ]);
    return withSource(fetchedAt, {
      leagueKey: checked.leagueKey,
      scope: table.scope.kind === "week" ? { week: table.scope.week } : "season",
      weeksCounted: period.weeks,
      categories: categoriesOut(table.settings.categories),
      teams: standingsRows(table, period, ownTeamKey),
    });
  },
});
