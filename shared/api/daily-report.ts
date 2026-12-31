/**
 * The daily report as the Report screen reads it: the sections of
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
  cause: z.object({ result: z.enum(["verified", "no-verified-cause"]) }),
  minutesTrend: checkSchema({
    direction: z.enum(["up", "down"]).nullable(),
    recentMinutes: z.array(nullableNumber),
    earlierMedian: nullableNumber,
    earlierGames: z.number(),
  }),
  sellHigh: checkSchema({
    last14Games: z.number(),
    wellAbove: z.array(z.string()),
    wellBelow: z.array(z.string()),
  }),
});

const injuryTagSchema = z.object({ tag: dailyPlayerSchema.shape.injuryToday });

const formPeriodSchema = z.object({
  gamesPlayed: z.number(),
  minutesPerGame: reportValueSchema,
  averages: valuesSchema,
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

const matchupTeamSchema = z.object({
  teamKey: z.string(),
  teamName: z.string(),
  games: z.object({ left: z.number() }).nullable(),
});

const paceSchema = z.object({ atPace: nullableNumber });

const addsLeftSchema = z.object({
  thisWeek: z.object({
    /** `left` is null when the league's cap is unknown; the whole value when the adds are. */
    value: z.object({ left: nullableNumber }).nullable(),
  }),
});

/** An available player in a ranking. */
const pickupSchema = z.object({
  rank: z.number(),
  playerKey: playerKeySchema,
  name: z.string(),
  nbaTeam: z.string(),
  eligiblePositions: z.array(z.string()),
  injury: dailyPlayerSchema.shape.injuryToday,
  owner: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("freeAgent") }),
    z.object({ kind: z.literal("waivers"), clearsOn: dateSchema }),
  ]),
  rosteredPercent: nullableNumber,
  averages: valuesSchema,
  /** The dates a game fills an open slot; streaming pickups only. */
  openSlotGames: z.object({ dates: z.array(dateSchema) }).optional(),
});

export type Pickup = z.infer<typeof pickupSchema>;

const rankingSchema = z.object({
  leftOut: z.object({ tooFewGames: z.number(), out: z.number().optional() }),
  /** How many players have no rank, by reason. */
  playersUnranked: z.record(z.string(), z.number()),
  players: z.array(pickupSchema),
});

export type PickupRankingView = z.infer<typeof rankingSchema>;

const openDaySchema = z.object({ date: dateSchema, open: z.number() });

const actionsBodySchema = z.object({
  score: z.object({
    team: matchupTeamSchema,
    opponent: matchupTeamSchema.nullable(),
    matchup: z
      .object({
        score: z.object({
          wins: z.number(),
          losses: z.number(),
          ties: z.number(),
          unavailable: z.number(),
          complete: z.boolean(),
        }),
      })
      .nullable(),
  }),
  /** By stat id; null in a week without an opponent. */
  categoriesInPlay: z
    .record(z.string(), checkSchema({ mine: paceSchema, theirs: paceSchema }))
    .nullable(),
  addsLeft: z.object({ mine: addsLeftSchema, theirs: addsLeftSchema.nullable() }),
  openLineupSlots: z.object({ days: z.array(openDaySchema).nullable() }),
  pool: z.object({ playersRead: z.number(), complete: z.boolean() }),
  streamingPickups: rankingSchema,
  longTermHolds: rankingSchema,
  dropSignals: z.array(
    z.object({ playerKey: playerKeySchema, name: z.string() }).extend(
      checkSchema({
        injury: z.string().nullable(),
        last14Games: nullableNumber,
        betterFreeAgents: z.number(),
        poolComplete: z.boolean(),
      }).shape
    )
  ),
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
