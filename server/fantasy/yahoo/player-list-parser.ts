import { z } from "zod";
import { PLAYER_PAGE_SIZE, type PlayerListQuery } from "../../../shared/api/daily-stats";
import type { PlayerPage, PlayerPoolQuery } from "../daily-stats-source";
import {
  dateSchema,
  nbaTeamSchema,
  playerKeySchema,
  teamKeySchema,
} from "../../../shared/api/daily-stats-values";
import { fragments, indexed, leagueSection, parseYahoo } from "../yahoo-shapes";
import { YAHOO_PERIOD } from "./player-period-totals";

/*
 * D5: one page of `/league/{L}/players;…;out=ownership,percent_owned,ranks`,
 * shapes as recorded in FAN-95 and FAN-149. Each player is a list: its property
 * fragments, then `{ ownership }`, `{ percent_owned }` and `{ player_ranks }`;
 * merging them gives one object.
 */

const STATUS = { available: "A", owned: "T", waivers: "W" } as const;
const SORT = { actualRank: "AR", overallRank: "OR" } as const;

/** Yahoo's search matches plain letters, so "Dončić" is sent as "Doncic". */
function plainLetters(text: string): string {
  return text.normalize("NFD").replace(/\p{Mark}/gu, "");
}

/**
 * The Yahoo path for one page of the player list. A season ranking sends no
 * `sort_type`, so the screens' path stays as FAN-149 recorded it.
 */
export function playerListPath(leagueKey: string, query: PlayerPoolQuery): string {
  const period = query.rankPeriod ?? "season";
  const filters = [
    `status=${STATUS[query.status]}`,
    query.position === undefined ? null : `position=${query.position}`,
    query.search === undefined ? null : `search=${encodeURIComponent(plainLetters(query.search))}`,
    `sort=${SORT[query.sort]}`,
    period === "season" ? null : `sort_type=${YAHOO_PERIOD[period]}`,
    `start=${query.start}`,
    `count=${PLAYER_PAGE_SIZE}`,
    "out=ownership,percent_owned,ranks",
  ].filter((filter) => filter !== null);
  return `/league/${leagueKey}/players;${filters.join(";")}`;
}

const ownership = z
  .discriminatedUnion("ownership_type", [
    z.object({
      ownership_type: z.literal("team"),
      owner_team_key: teamKeySchema,
      owner_team_name: z.string().min(1),
    }),
    z.object({ ownership_type: z.literal("freeagents") }),
    z.object({ ownership_type: z.literal("waivers"), waiver_date: dateSchema }),
  ])
  .transform((owner): PlayerPage["players"][number]["ownership"] => {
    switch (owner.ownership_type) {
      case "team":
        return { kind: "team", teamKey: owner.owner_team_key, teamName: owner.owner_team_name };
      case "waivers":
        return { kind: "waivers", clearsOn: owner.waiver_date };
      case "freeagents":
        return { kind: "freeAgent" };
    }
  });

/** Percentage points, sent as a number or as text such as "-15" or "2.5". */
const percentPoints = z.union([
  z.number(),
  z
    .string()
    .regex(/^[+-]?\d+(\.\d+)?$/, "must be a number")
    .transform(Number),
]);

/** Yahoo leaves `value` out for players under 1%; that is null ("<1%"), never 0. */
export const percentOwned = fragments(
  z.object({
    coverage_type: z.literal("week"),
    week: z.coerce.number().int().positive(),
    value: percentPoints.pipe(z.number().min(0).max(100)).optional(),
    delta: percentPoints,
  })
).transform(({ week, value, delta }) => ({ week, percent: value ?? null, change: delta }));

/** One of Yahoo's ranks; `rank_value` is "-" when Yahoo has no rank. */
const playerRank = z.object({
  player_rank: z.object({
    rank_type: z.string().min(1),
    rank_value: z.union([z.literal("-"), z.coerce.number().int().positive()]),
    /** On season ranks (`S`), the season they rank; absent or "-" on the others. */
    rank_season: z.string().optional(),
  }),
});

type PlayerRanks = z.infer<typeof playerRank>[];

/**
 * The rank matching the list's sort, as FAN-149's live capture showed: `sort=AR`
 * follows the `S` rank of the league's season, `sort=OR` the `OR` rank. Null
 * when Yahoo sends no such rank or "-".
 */
function rankFor(ranks: PlayerRanks, sort: PlayerListQuery["sort"], season: string) {
  const wanted = ranks.find(({ player_rank: rank }) =>
    sort === "actualRank"
      ? rank.rank_type === "S" && rank.rank_season === season
      : rank.rank_type === "OR"
  );
  const value = wanted?.player_rank.rank_value;
  return typeof value === "number" ? value : null;
}

const injury = (status: string | undefined, note: string | undefined) =>
  status === undefined ? null : { designation: status, reason: note ?? null };

/** A listed player, read for the list's sort in the league's season. */
const listedPlayer = (sort: PlayerListQuery["sort"], season: string) =>
  z.object({
    player: fragments(
      z.object({
        player_key: playerKeySchema,
        name: z.object({ full: z.string().min(1) }),
        editorial_team_abbr: nbaTeamSchema,
        display_position: z.string().min(1),
        /** GTD, O, NA (not active) and so on; absent when healthy. */
        status: z.string().min(1).optional(),
        injury_note: z.string().min(1).optional(),
        ownership,
        percent_owned: percentOwned,
        /** Yahoo leaves the block out for a player it doesn't rank. */
        player_ranks: z.array(playerRank).optional(),
      })
    ).transform((player): PlayerPage["players"][number] => ({
      player: {
        playerKey: player.player_key,
        name: player.name.full,
        nbaTeam: player.editorial_team_abbr,
        positions: player.display_position.split(","),
        injuryToday: injury(player.status, player.injury_note),
      },
      ownership: player.ownership,
      rostered: player.percent_owned,
      rank: rankFor(player.player_ranks ?? [], sort, season),
    })),
  });

/** An empty page is `players: []`; a full one is Yahoo's indexed collection. */
const listedPlayers = (sort: PlayerListQuery["sort"], season: string) =>
  z.union([
    z.array(z.never()).length(0),
    indexed(listedPlayer(sort, season).transform(({ player }) => player)),
  ]);

const playerListBody = z.object({
  fantasy_content: z.object({ league: z.array(z.unknown()) }),
});

/** The league's season, which names its current season ranks. */
const leagueSeason = z.object({ season: z.union([z.string().min(1), z.number()]) });

/** One page of the list, read from Yahoo's body; `fetchedAt` is stamped by the service. */
export function parsePlayerPage(
  body: unknown,
  query: Pick<PlayerListQuery, "start" | "sort">
): PlayerPage {
  const sections = parseYahoo(playerListBody, body).fantasy_content.league;
  const season = String(parseYahoo(leagueSeason, sections[0]).season);
  const players = parseYahoo(listedPlayers(query.sort, season), leagueSection(sections, "players"));
  return { start: query.start, hasMore: players.length === PLAYER_PAGE_SIZE, players };
}
