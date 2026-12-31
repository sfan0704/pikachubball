import { z } from "zod";
import type { LeagueRules, RosterSlot, TeamMoves } from "../../shared/domain";
import { parseSeasonTable, readLeague } from "./league-tables";
import {
  fragments,
  indexed,
  leagueSection,
  parseYahoo,
  yahooFlag,
  yahooInteger,
} from "./yahoo-shapes";
import { nbaSlotFits, nbaSlotKind } from "./yahoo/nba-roster-slots";

const count = yahooInteger.pipe(z.number().nonnegative());

const rosterPositionSchema = z.object({
  roster_position: z.object({
    position: z.string().min(1),
    count,
    is_starting_position: yahooFlag,
  }),
});

/*
 * The settings the rules read. Each one Yahoo may leave out is optional, so a
 * missing setting becomes null instead of failing the call.
 */
const rulesSettingsSchema = z.tuple([
  z.object({
    roster_positions: z.array(rosterPositionSchema),
    max_adds: count.optional(),
    max_weekly_adds: count.optional(),
    waiver_type: z.string().min(1).optional(),
    waiver_time: count.optional(),
    uses_faab: yahooFlag.optional(),
    trade_end_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    trade_ratify_type: z.string().optional(),
    trade_reject_time: count.optional(),
    uses_playoff: yahooFlag.optional(),
    playoff_start_week: count.optional(),
    num_playoff_teams: count.optional(),
    is_auction_draft: yahooFlag.optional(),
  }),
]);
type RulesSettings = z.infer<typeof rulesSettingsSchema>[number];

const teamMovesSchema = z.object({
  team_key: z.string().min(1),
  name: z.string(),
  roster_adds: z
    .object({ coverage_type: z.string(), coverage_value: yahooInteger, value: count })
    .optional(),
  number_of_moves: count.optional(),
  number_of_trades: count.optional(),
  waiver_priority: count.optional(),
  faab_balance: z.coerce.number().nonnegative().optional(),
});
type YahooTeamMoves = z.infer<typeof teamMovesSchema>;

const movesStandingsSchema = z.tuple([
  z.object({ teams: indexed(z.object({ team: fragments(teamMovesSchema) })) }),
]);

function toSlots(settings: RulesSettings): RosterSlot[] {
  return settings.roster_positions.map(({ roster_position: slot }) => ({
    position: slot.position,
    count: slot.count,
    kind: nbaSlotKind(slot.position, slot.is_starting_position),
    fits: nbaSlotFits(slot.position),
  }));
}

function toMoves(team: YahooTeamMoves, usesFaab: boolean | null): TeamMoves {
  const adds = team.roster_adds;
  return {
    teamKey: team.team_key,
    teamName: team.name,
    addsThisWeek:
      adds?.coverage_type === "week" ? { week: adds.coverage_value, used: adds.value } : null,
    addsThisSeason: team.number_of_moves ?? null,
    tradesThisSeason: team.number_of_trades ?? null,
    waiverPriority: team.waiver_priority ?? null,
    // Yahoo sends a balance even in a league without FAAB; it means nothing there.
    faabLeft: usesFaab === false ? null : (team.faab_balance ?? null),
  };
}

function playoffs(settings: RulesSettings) {
  // A league without playoffs has no playoff week or teams, whatever else Yahoo sends.
  if (settings.uses_playoff === false) {
    return { playoffStartWeek: null, playoffTeams: null };
  }
  return {
    playoffStartWeek: settings.playoff_start_week ?? null,
    playoffTeams: settings.num_playoff_teams ?? null,
  };
}

/** Yahoo's trade review codes; any other code is one the app doesn't know. */
const TRADE_REVIEWERS: Readonly<Record<string, LeagueRules["tradeReview"]["by"]>> = {
  vote: "vote",
  commish: "commissioner",
  none: "none",
};

function tradeReviewOf(settings: RulesSettings): LeagueRules["tradeReview"] {
  const code = settings.trade_ratify_type;
  return {
    by: code === undefined ? null : (TRADE_REVIEWERS[code] ?? null),
    days: settings.trade_reject_time ?? null,
  };
}

function draftTypeOf(settings: RulesSettings): LeagueRules["draftType"] {
  if (settings.is_auction_draft === undefined) {
    return null;
  }
  return settings.is_auction_draft ? "auction" : "snake";
}

/**
 * Yahoo's lineup deadline code for "each player locks at their own tip-off".
 * Adds made during the day started that same day in both recorded leagues with
 * it (FAN-235); what other codes do to an add isn't known.
 */
const INTRADAY = "intraday";

/**
 * The league's rules and every team's moves from a
 * `/league/{key};out=settings,standings` response, the same call as the season
 * table: categories, roster slots, add caps, waivers, trade deadline and
 * review, playoffs, draft type, and per team adds, trades, waiver priority and FAAB.
 */
export function parseLeagueRules(response: unknown, fetchedAt: string): LeagueRules {
  // The season table checks the league and reads its categories the same way every screen does.
  const table = parseSeasonTable(response, fetchedAt);
  const { meta, sections } = readLeague(response);
  const [settings] = parseYahoo(rulesSettingsSchema, leagueSection(sections, "settings"));
  const [standings] = parseYahoo(movesStandingsSchema, leagueSection(sections, "standings"));
  const usesFaab = settings.uses_faab ?? null;
  return {
    leagueKey: table.settings.leagueKey,
    categories: table.settings.categories,
    rosterSlots: toSlots(settings),
    seasonAddCap: settings.max_adds ?? null,
    weeklyAddCap: settings.max_weekly_adds ?? null,
    waivers: {
      type: settings.waiver_type ?? null,
      days: settings.waiver_time ?? null,
      usesFaab,
    },
    addsCountSameDay: meta.weekly_deadline === INTRADAY ? true : null,
    tradeDeadline: settings.trade_end_date ?? null,
    tradeReview: tradeReviewOf(settings),
    ...playoffs(settings),
    draftType: draftTypeOf(settings),
    teams: standings.teams.map(({ team }) => toMoves(team, usesFaab)),
    fetchedAt,
  };
}
