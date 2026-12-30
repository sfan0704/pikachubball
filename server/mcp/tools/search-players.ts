import { z } from "zod";
import {
  playerListQuerySchema,
  statPeriodSchema,
  type PlayerListResponse,
} from "../../../shared/api/daily-stats";
import { leagueKeySchema, nbaTeamSchema } from "../../../shared/api/daily-stats-values";
import { ValidationError } from "../../../shared/api/errors";
import {
  FIRST_PAGE,
  fillPage,
  MAX_YAHOO_PAGES,
  PLAYER_PAGE_SIZE,
  perGameAverages,
  scheduleByTeam,
  type FilledPage,
  type LeagueCategory,
  needsSchedule,
  noTeamFits,
  teamFits,
  type PageCursor,
  type ScheduleDay,
  type TeamFilter,
  type TeamSchedule,
} from "../../../shared/domain";
import {
  getSchedule,
  getWeeks,
  listPlayers,
  type DailyStatsAccess,
} from "../../services/daily-stats-service";
import { getLeagueScope } from "../../services/league-scope-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import {
  agentPeriodSchema,
  minutesPerGameValue,
  periodDates,
  readPeriodTotals,
  type PeriodTotalsRead,
} from "../period-totals";
import { categoriesOut, categoryValues, withSource } from "../tool-values";

type ListedPlayer = PlayerListResponse["players"][number];

const input = {
  leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
  status: z
    .enum(["available", "waivers", "owned"])
    .default("available")
    .describe("available: free agents and waivers; waivers: only waivers; owned: on a team"),
  position: playerListQuerySchema.shape.position.describe(
    "An eligible position: PG, SG, G, SF, PF, F or C"
  ),
  nbaTeam: nbaTeamSchema.optional().describe("An NBA team abbreviation, for example PHI"),
  search: playerListQuerySchema.shape.search.describe("Part of a player's name"),
  minGamesLeft: z
    .number()
    .int()
    .min(0)
    .max(7)
    .optional()
    .describe("At least this many NBA games left this scoring week"),
  playsTonight: z
    .boolean()
    .optional()
    .describe(
      "Only players whose NBA team plays today (US Eastern); injured players (O, INJ and others) stay in unless healthyOnly is true"
    ),
  playsTomorrow: z.boolean().optional().describe("Only players whose NBA team plays tomorrow"),
  period: agentPeriodSchema
    .default("season")
    .describe(
      "Which games the averages, games played and minutes cover: season, last7, last14 or last30 (the last 7, 14 or 30 days, ending yesterday)"
    ),
  rankPeriod: statPeriodSchema
    .default("season")
    .describe(
      "Which Yahoo rank orders the whole pool: season, last7 or last30 (Yahoo's rank over the last 7 or 30 days)"
    ),
  sort: z
    .union([z.literal("rank"), z.string().regex(/^\d+$/, "must be rank or a category stat id")])
    .default("rank")
    .describe(
      "rank (Yahoo's rank for rankPeriod) or a category stat id, which reorders the page by that average"
    ),
  freeAgentsOnly: z
    .boolean()
    .optional()
    .describe("Only free agents, no waiver players; needs status available"),
  healthyOnly: z
    .boolean()
    .optional()
    .describe("Only players with no injury designation today (no GTD, DTD, Q, O, INJ or NA)"),
  page: z
    .string()
    .regex(/^\d+:\d+$/, "must be a nextPage value from an earlier call")
    .optional()
    .describe("nextPage from the previous call, for the next 25"),
};

type SearchInput = z.infer<z.ZodObject<typeof input>>;

function cursorOf(page: string | undefined): PageCursor {
  if (page === undefined) {
    return FIRST_PAGE;
  }
  const [start, skip] = page.split(":").map(Number);
  if (start % PLAYER_PAGE_SIZE !== 0) {
    throw new ValidationError("page must be a nextPage value from an earlier call");
  }
  return { start, skip };
}

/** The schedule and NBA team filters as the shared team rule takes them. */
function teamFilterOf(search: SearchInput): TeamFilter {
  const plays: ScheduleDay[] = [];
  if (search.playsTonight === true) {
    plays.push("tonight");
  }
  if (search.playsTomorrow === true) {
    plays.push("tomorrow");
  }
  return { nbaTeam: search.nbaTeam ?? null, plays, minGamesLeft: search.minGamesLeft ?? 0 };
}

const DAY_WORDS: Readonly<Record<ScheduleDay, string>> = {
  tonight: "tonight",
  tomorrow: "tomorrow",
  backToBack: "tonight and tomorrow",
};

/** One line on why no player can match, for example "No NBA team has 2 or more games left this scoring week". */
function noneCanMatchReason({ nbaTeam, plays, minGamesLeft }: TeamFilter): string {
  const anyTeam = nbaTeam === null;
  const games =
    minGamesLeft > 0
      ? `${minGamesLeft} or more ${minGamesLeft === 1 ? "game" : "games"} left this scoring week`
      : "";
  const days = plays.map((day) => DAY_WORDS[day]).join(" and ");
  const what =
    days === ""
      ? `${anyTeam ? "has" : "have"} ${games}`
      : `${anyTeam ? "plays" : "play"} ${days}${games === "" ? "" : ` with ${games}`}`;
  return `${anyTeam ? "No NBA team" : `${nbaTeam} doesn't`} ${what}`;
}

/** Whether a row passes the schedule, NBA team, free-agent and healthy filters. */
function rowFilter(
  search: SearchInput,
  byTeam: ReadonlyMap<string, TeamSchedule>,
  filter: TeamFilter
): (row: ListedPlayer) => boolean {
  return ({ player, ownership }) =>
    teamFits(player.nbaTeam, byTeam.get(player.nbaTeam), filter) &&
    (search.freeAgentsOnly !== true || ownership.kind === "freeAgent") &&
    (search.healthyOnly !== true || player.injuryToday === null);
}

/** Each NBA team's games this scoring week, tonight and tomorrow; empty outside a scoring week. */
async function schedules(context: ToolContext, access: DailyStatsAccess, leagueKey: string) {
  const [schedule, weeks] = await Promise.all([
    getSchedule(access, leagueKey),
    getWeeks(access, leagueKey),
  ]);
  const today = context.today();
  const week = weeks.weeks.find(({ start, end }) => start <= today && today <= end);
  const byTeam: ReadonlyMap<string, TeamSchedule> = week
    ? scheduleByTeam(schedule.teams, {
        now: context.clock.now(),
        timeZone: "America/New_York",
        week,
      })
    : new Map();
  return { byTeam, fetchedAt: [schedule.fetchedAt, weeks.fetchedAt] };
}

/** Reads Yahoo's pages from the cursor until the filled page is known, at most 8 pages. */
async function filledPage(
  access: DailyStatsAccess,
  search: SearchInput,
  passes: (row: ListedPlayer) => boolean
): Promise<{ page: FilledPage<ListedPlayer>; fetchedAt: string[] }> {
  const cursor = cursorOf(search.page);
  const pages: PlayerListResponse[] = [];
  for (;;) {
    const result = fillPage(pages, cursor, passes, MAX_YAHOO_PAGES);
    if (result.kind === "filled") {
      return { page: result.page, fetchedAt: pages.map((page) => page.fetchedAt) };
    }
    const more = await Promise.all(
      Array.from({ length: result.pages - pages.length }, (_, index) =>
        listPlayers(access, search.leagueKey, {
          status: search.status,
          position: search.position,
          search: search.search,
          sort: "actualRank",
          rankPeriod: search.rankPeriod,
          start: cursor.start + (pages.length + index) * PLAYER_PAGE_SIZE,
        })
      )
    );
    pages.push(...more);
  }
}

/** The page reordered by one category's average, best first; unknown averages go last. */
function sortedBy<T extends { averages: Readonly<Record<string, number | null>> }>(
  rows: readonly T[],
  category: LeagueCategory | undefined
): T[] {
  if (category === undefined) {
    return [...rows];
  }
  const value = (row: T) => row.averages[category.statId] ?? null;
  const better = category.direction === "higher" ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const [x, y] = [value(a.row), value(b.row)];
      if (x === null || y === null) {
        return (x === null ? 1 : 0) - (y === null ? 1 : 0) || a.index - b.index;
      }
      return better * (x - y) || a.index - b.index;
    })
    .map(({ row }) => row);
}

function ownerOf(ownership: ListedPlayer["ownership"]) {
  return ownership.kind === "team"
    ? { kind: "team", teamKey: ownership.teamKey, teamName: ownership.teamName }
    : ownership;
}

/** The page's rows with their period averages and schedule, in the order asked for. */
function rowsOut(
  page: FilledPage<ListedPlayer>,
  totals: PeriodTotalsRead | null,
  byTeam: ReadonlyMap<string, TeamSchedule>,
  { categories, sort }: { categories: readonly LeagueCategory[]; sort: string }
) {
  const rows = page.rows.map(({ player, ownership, rostered, rank }) => {
    const period = totals?.byPlayer.get(player.playerKey);
    const schedule = byTeam.get(player.nbaTeam);
    return {
      playerKey: player.playerKey,
      name: player.name,
      nbaTeam: player.nbaTeam,
      eligiblePositions: player.positions,
      injury: player.injuryToday,
      owner: ownerOf(ownership),
      rostered: {
        percent: rostered.percent,
        underOnePercent: rostered.percent === null,
        change: rostered.change,
      },
      yahooRank: rank,
      gamesPlayed: period?.gamesPlayed ?? null,
      minutesPerGame: minutesPerGameValue(period),
      averages: period ? perGameAverages(period, categories) : {},
      schedule: schedule
        ? {
            gamesLeftThisWeek: schedule.gamesLeftThisWeek,
            gamesThisWeek: schedule.gamesThisWeek,
            playsTonight: schedule.tonight,
            playsTomorrow: schedule.tomorrow,
          }
        : null,
    };
  });
  return sortedBy(
    rows,
    categories.find((category) => category.statId === sort)
  ).map((row) => ({ ...row, averages: categoryValues(row.averages, categories) }));
}

/** `search_players`: one page of the league's player pool, filtered and with per-game averages. */
export const searchPlayersTool = defineTool({
  name: "search_players",
  title: "Search the league's players",
  description:
    "Up to 25 players of the league's pool in Yahoo's rank order, as the Players screen pages " +
    "them: playerKey, name, NBA team, eligiblePositions, injury, owner (a team, waivers " +
    "with the day they clear, or free agent), Yahoo-wide rostered % and its change this week, " +
    "Yahoo rank, games played, minutes per game and per-game averages in the league's " +
    "categories for the period, and NBA games left this scoring week, tonight and tomorrow. " +
    "period picks those numbers: season, last7, last14 or last30 (the last 7, 14 or 30 days, " +
    "all ending yesterday; last14 is summed from each player's game log, as Yahoo has no " +
    "14-day period; periodDates gives its first and last date, null for Yahoo's own " +
    "periods, whose dates Yahoo doesn't send). For each game's minutes, call " +
    "get_player_games with from set to periodDates.from. sort by a category stat id " +
    "reorders only the returned page by that average, not the whole pool. rankPeriod picks " +
    "the order of the whole pool: Yahoo's rank this season (default), or over the last 7 or " +
    "30 days (last7, last30), to find who is playing best lately across every player; " +
    "yahooRank stays the season rank. Set period to match to see the same days' averages. Filters: status, position, NBA team, name, games left, " +
    "tonight, tomorrow, freeAgentsOnly and healthyOnly. Filters other than status, position " +
    "and name read up to 8 Yahoo pages to fill the page. Pass nextPage back as page for " +
    "more; nextPage is null when nothing more can match. Yahoo gives no total result count, " +
    "so there is none; yahooPositions says which of Yahoo's list positions the page covered. " +
    "When no NBA team's schedule fits the filters this scoring week, players is empty, " +
    "nextPage is null and noneCanMatch says why. available means free agents and waiver " +
    "players: owner.kind tells them apart, with the day a waiver player clears; " +
    "freeAgentsOnly drops waiver players. Injured players are included unless healthyOnly " +
    "is true: otherwise check injury (for example O for out) before suggesting a pickup. " +
    AGENT_RULES,
  input,
  async run(search, context) {
    if (search.freeAgentsOnly === true && search.status !== "available") {
      throw new ValidationError("freeAgentsOnly needs status available");
    }
    const checked = await requireAgentLeague(context, search.leagueKey);
    const access = context.dailyStats();
    const [table, { byTeam, fetchedAt }] = await Promise.all([
      getLeagueScope(context.storage, context.leagues, checked.leagueKey, "current"),
      schedules(context, access, checked.leagueKey),
    ]);
    const filter = teamFilterOf(search);
    if (needsSchedule(filter) && byTeam.size === 0) {
      throw new ValidationError(
        "No scoring week is in progress, so games left, tonight and tomorrow can't be told"
      );
    }
    const categories = table.settings.categories;
    if (noTeamFits(byTeam, filter)) {
      return withSource([table.fetchedAt, ...fetchedAt], {
        leagueKey: checked.leagueKey,
        period: search.period,
        periodDates: periodDates(search.period, context.today()),
        categories: categoriesOut(categories),
        players: [],
        nextPage: null,
        noneCanMatch: noneCanMatchReason(filter),
      });
    }
    const filled = await filledPage(access, search, rowFilter(search, byTeam, filter));
    const keys = filled.page.rows.map((row) => row.player.playerKey);
    const totals =
      keys.length === 0
        ? null
        : await readPeriodTotals(
            access,
            checked.leagueKey,
            { period: search.period, today: context.today() },
            keys
          );
    return withSource(
      [table.fetchedAt, ...fetchedAt, ...filled.fetchedAt, ...(totals ? [totals.fetchedAt] : [])],
      {
        leagueKey: checked.leagueKey,
        period: search.period,
        periodDates: periodDates(search.period, context.today()),
        categories: categoriesOut(categories),
        yahooPositions: { first: filled.page.first, last: filled.page.last },
        players: rowsOut(filled.page, totals, byTeam, {
          categories,
          sort: search.sort,
        }),
        nextPage: filled.page.next ? `${filled.page.next.start}:${filled.page.next.skip}` : null,
      }
    );
  },
});
