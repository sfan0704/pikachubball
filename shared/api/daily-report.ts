/**
 * The daily report as the Analytics screen reads it: the sections of
 * `get_daily_report`, with the fields the screen shows. A field a section adds
 * for agents only is dropped here.
 */
import { z } from "zod";
import { teamParamsSchema } from "./daily-stats";
import { dailyPlayerSchema, dateSchema, playerKeySchema } from "./daily-stats-values";
import { leagueCategorySchema } from "./team-table";

/** The report sections the screen has, by the names the agent tool gives them. */
export const reportSectionSchema = z.enum(["my_players", "opponent_players", "actions"]);

export type ReportSectionName = z.infer<typeof reportSectionSchema>;

/**
 * The path and query of `GET /api/leagues/:key/teams/:team/report/:section?punts=`:
 * punts are the punted categories' stat ids, comma-separated; left out for none.
 */
export const dailyReportRequestSchema = teamParamsSchema.and(
  z.object({
    section: reportSectionSchema,
    punts: z
      .string()
      .regex(/^\d+(,\d+)*$/, "must be category stat ids")
      .max(200)
      .transform((value) => value.split(","))
      .optional(),
  })
);

const nullableNumber = z.number().nullable();

/** A value, or null when it is missing; a ratio also has its makes and attempts. */
const reportValueSchema = z.object({
  value: nullableNumber,
  numerator: z.number().optional(),
  denominator: z.number().optional(),
});

export type ReportValue = z.infer<typeof reportValueSchema>;

/** Values by the league's category stat ids. */
const valuesSchema = z.record(z.string(), reportValueSchema);

/** A rule's answer with the numbers behind it. */
const checkSchema = <Numbers extends z.ZodRawShape>(numbers: Numbers) =>
  z.object({ result: z.enum(["yes", "no", "not-checked"]), numbers: z.object(numbers) });

const minutesNumbers = { normalMinutes: nullableNumber };

const findingsSchema = z.object({
  blowout: checkSchema({ ...minutesNumbers, margin: nullableNumber }),
  foulTrouble: checkSchema({ ...minutesNumbers, fouls: nullableNumber }),
  roleChange: checkSchema({
    started: z.boolean().nullable(),
    startedPrevious: z.boolean().nullable(),
  }),
  cause: z.object({
    result: z.enum(["verified", "no-verified-cause"]),
    causes: z.array(z.enum(["blowout", "foul-trouble", "role-change"])),
  }),
  minutesTrend: checkSchema({
    direction: z.enum(["up", "down"]).nullable(),
    recentMinutes: z.array(nullableNumber),
    earlierMedian: nullableNumber,
    earlierGames: z.number(),
  }),
});

const injuryTagSchema = z.object({ tag: dailyPlayerSchema.shape.injuryToday });

const formPeriodSchema = z.object({
  gamesPlayed: z.number(),
  minutesPerGame: reportValueSchema,
  averages: valuesSchema,
  /** Points per shooting attempt. */
  shootingEfficiency: nullableNumber,
});

/** How strongly a cell is colored: 0 not at all, 1 light, 2 dark. */
const shadeSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

/** The game against the player's average before it. */
const nightSchema = z.object({
  /** By stat id: minutes, every category and the attempts behind a percentage. */
  stats: z.record(z.string(), z.object({ difference: nullableNumber, shade: shadeSchema })),
  /** 0 for a normal night. */
  unusualness: z.number(),
  last30: formPeriodSchema,
});

/** A player who played on the report date: that game, their form and every finding. */
const reportedPlayerSchema = z.object({
  playerKey: playerKeySchema,
  name: z.string(),
  nbaTeam: z.string(),
  eligiblePositions: z.array(z.string()),
  injury: injuryTagSchema,
  line: z.object({
    game: z
      .object({
        opponent: z.string(),
        home: z.boolean(),
        /** Present once the game is final, as every reported game is. */
        result: z.enum(["W", "L"]).optional(),
        /** "118-120", the player's team first. */
        score: z.string().optional(),
      })
      .nullable(),
    minutes: reportValueSchema,
    stats: valuesSchema,
  }),
  form: z.object({ season: formPeriodSchema, last14: formPeriodSchema }),
  findings: findingsSchema,
  /** Null for a player with too few games to have an average. */
  night: nightSchema.nullable(),
});

export type ReportedPlayer = z.infer<typeof reportedPlayerSchema>;

/** A player on the roster who didn't play, with why. */
const notPlayedSchema = z.object({
  playerKey: playerKeySchema,
  name: z.string(),
  nbaTeam: z.string(),
  reason: z.enum(["no-game", "did-not-play", "not-yet-played", "unavailable"]),
  injury: injuryTagSchema,
});

export type NotPlayedPlayer = z.infer<typeof notPlayedSchema>;

const playersBodySchema = z.object({
  /** Null for the opponent in a week without one. */
  team: z.object({ teamKey: z.string(), teamName: z.string().nullable() }).nullable(),
  players: z.array(reportedPlayerSchema),
  notPlayed: z.array(notPlayedSchema),
});

const matchupTeamSchema = z.object({ teamKey: z.string(), teamName: z.string() });

/** A limit on adds: what is left of it, that there is none, or that it couldn't be read. */
const addBalanceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("limited"), left: z.number() }),
  z.object({ kind: z.literal("unlimited") }),
  z.object({ kind: z.literal("unreadable"), reason: z.string() }),
]);

export type AddBalanceView = z.infer<typeof addBalanceSchema>;

const addsLeftSchema = z.object({ thisWeek: addBalanceSchema, thisSeason: addBalanceSchema });

export type AddsLeftView = z.infer<typeof addsLeftSchema>;

/** Each category's chance to win by stat id, 0 to 1, a tie counting as half; null without a forecast. */
const chancesSchema = z.record(z.string(), nullableNumber);

/** Why there is no order for this week. */
const noOrderReasonSchema = z.enum([
  "no-forecast",
  "limit-unreadable",
  "all-punted",
  "no-usable-night",
  "settled",
]);

/** How the players available this week are sorted. */
const weekOrderSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("streaming"),
    /** A ceiling, not a target. */
    addsAllowed: z.number(),
    /** No adds are left, so the order shows what one would do. */
    hypothetical: z.boolean(),
    /** The most one spot can bring by number of adds, from 1. */
    winsByAdds: z
      .array(z.object({ adds: z.number(), winsAdded: z.number(), thisAddBrings: z.number() }))
      .nonempty(),
  }),
  z.object({ kind: z.literal("equal-weights") }),
  z.object({ kind: z.literal("none"), reason: noOrderReasonSchema }),
]);

export type WeekOrder = z.infer<typeof weekOrderSchema>;

/** An available player in a ranking. */
const pickupSchema = z.object({
  playerKey: playerKeySchema,
  name: z.string(),
  nbaTeam: z.string(),
  eligiblePositions: z.array(z.string()),
  injury: dailyPlayerSchema.shape.injuryToday,
  owner: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("freeAgent") }),
    z.object({ kind: z.literal("waivers"), clearsOn: dateSchema }),
  ]),
  /** Season averages. */
  averages: valuesSchema,
});

export type Pickup = z.infer<typeof pickupSchema>;

/** The nights a player's games fit an open slot: those that count, and those that wait or go to a later add. */
const nightsSchema = z.object({
  countedNights: z.array(dateSchema),
  unusedNights: z.array(dateSchema),
});

/** What one open spot brings when it starts with this player. */
const streamPlanSchema = z.object({
  /** Category wins added by the whole plan, and by the player's own nights. */
  winsAdded: z.number(),
  ownWinsAdded: z.number(),
  plannedAdds: z.number(),
  chancesAfterOwnNights: chancesSchema,
  chancesAfterLaterAdds: chancesSchema,
});

export type StreamPlanView = z.infer<typeof streamPlanSchema>;

/** A player available this week; no plan in a week without an opponent. */
const weekPickupSchema = pickupSchema.extend({
  ...nightsSchema.shape,
  plan: streamPlanSchema.nullable(),
});

export type WeekPickup = z.infer<typeof weekPickupSchema>;

const rankingSchema = z.object({
  leftOut: z.object({
    outForSeason: z.number(),
    tooFewGames: z.number(),
    out: z.number().optional(),
  }),
  /** How many players have no rank, by reason. */
  playersUnranked: z.record(z.string(), z.number()),
  players: z.array(pickupSchema),
});

export type PickupRankingView = z.infer<typeof rankingSchema>;

const weekRankingSchema = rankingSchema.extend({
  order: weekOrderSchema,
  players: z.array(weekPickupSchema),
});

/** One category's chance as it stands, or why it has none. */
const categoryChanceSchema = z.object({
  chance: nullableNumber,
  /** Nothing is left to play, so the result is certain. */
  settled: z.boolean(),
  reason: z.string().optional(),
});

export type CategoryChance = z.infer<typeof categoryChanceSchema>;

const openDaySchema = z.object({ date: dateSchema, open: z.number() });

const resultSchema = z.enum(["win", "loss", "tie", "unavailable"]);

/** One category's differences, the team's value minus the opponent's. */
const categoryDiffSchema = z.object({
  total: nullableNumber,
  fromGames: nullableNumber,
  fromPlay: nullableNumber,
  toCome: nullableNumber,
  final: nullableNumber,
  result: resultSchema,
  finalResult: resultSchema,
  decided: z.boolean(),
});

export type CategoryDiffView = z.infer<typeof categoryDiffSchema>;

const sidesSchema = z.object({ mine: nullableNumber, theirs: nullableNumber });

const weekDiffSchema = z.object({
  gamesPlayed: sidesSchema,
  gamesLeft: sidesSchema,
  /** By category stat id. */
  categories: z.record(z.string(), categoryDiffSchema),
});

export type WeekDiffView = z.infer<typeof weekDiffSchema>;

const outlookSchema = z.object({
  /** Null in a week without an opponent. */
  diff: weekDiffSchema.nullable(),
});

const actionsBodySchema = z.object({
  outlook: outlookSchema,
  score: z.object({
    team: matchupTeamSchema,
    opponent: matchupTeamSchema.nullable(),
    /** Each team's games in progress, already in its totals; null when unknown or without an opponent. */
    gamesLive: z.object({ mine: z.number().nullable(), theirs: z.number().nullable() }),
  }),
  /** By category stat id; null in a week without an opponent. */
  categoryChances: z.record(z.string(), categoryChanceSchema).nullable(),
  addsLeft: z.object({ mine: addsLeftSchema, theirs: addsLeftSchema.nullable() }),
  openLineupSlots: z.object({ days: z.array(openDaySchema).nullable() }),
  pool: z.object({ playersRead: z.number(), complete: z.boolean() }),
  availableThisWeek: weekRankingSchema,
  availableThisSeason: rankingSchema,
});

const fetchedAt = z.string().datetime();

/** Why a league has no report now. */
const noReportSchema = z.object({
  status: z.enum(["season-not-started", "season-finished", "no-finished-games"]),
  fetchedAt,
});

/** What every section says about the day it covers. */
const readySchema = z.object({
  status: z.literal("ready"),
  /** The oldest Yahoo read behind the section. */
  fetchedAt,
  /** The last finished NBA day, US Eastern. */
  reportDate: dateSchema,
  /** Whether that day counts in the current matchup; null when Yahoo doesn't date the week. */
  inCurrentWeek: z.boolean().nullable(),
  /** Why the report isn't on yesterday, when it is on an earlier day. */
  yesterday: z.enum(["reported", "no-games", "not-finished"]),
  /** The league's categories, in its order. */
  categories: z.array(leagueCategorySchema),
});

/** The body of `…/report/my_players` and `…/report/opponent_players`. */
export const playersReportSchema = z.discriminatedUnion("status", [
  noReportSchema,
  readySchema.extend(playersBodySchema.shape),
]);

export type PlayersReport = z.infer<typeof playersReportSchema>;

/** The body of `…/report/actions`. */
export const actionsReportSchema = z.discriminatedUnion("status", [
  noReportSchema,
  readySchema.extend(actionsBodySchema.shape),
]);

export type ActionsReport = z.infer<typeof actionsReportSchema>;

/** Why there is no report: the statuses without a section. */
export type NoReportStatus = z.infer<typeof noReportSchema>["status"];

/** A section's report once there is one. */
export type ReadyReport<Report extends { status: string }> = Extract<Report, { status: "ready" }>;
