/**
 * The league-level datasets of the fixture league: the player pool pages, a
 * team's moves and pending moves, the draft and the scoring weeks.
 */
import type { PlayerListQuery, StatPeriod } from "../../../shared/api/daily-stats";
import { PLAYER_PAGE_SIZE } from "../../../shared/api/daily-stats";
import { addDays, mondayOf } from "../../../shared/domain";
import type {
  Draft,
  NamedPlace,
  PendingMoves,
  PlayerPage,
  PlayerPoolQuery,
  TransactionPage,
  TransactionQuery,
  Transactions,
  Weeks,
} from "../daily-stats-source";
import { TRANSACTION_PAGE_SIZE } from "../daily-stats-source";
import {
  ADDED_SLOT,
  CLAIMED_SLOT,
  FIXTURE_TEAM_COUNT,
  allPlayers,
  droppedPlayer,
  isOnWaivers,
  rosterPlayer,
  swapDate,
  teamOf,
  type FixturePlayer,
} from "./fixture-players";

/** The scoring week that contains today; the fixture season has 20. */
const CURRENT_WEEK = 5;
const WEEK_COUNT = 20;

/** The fixture's team names, as the recorded league names them. */
export function teamName(team: number): string {
  return `Team ${team}`;
}

function ownershipOf(
  league: string,
  number: number,
  today: string
): PlayerPage["players"][number]["ownership"] {
  const team = teamOf(number);
  if (team !== null) {
    return { kind: "team", teamKey: `${league}.t.${team}`, teamName: teamName(team) };
  }
  return isOnWaivers(number)
    ? { kind: "waivers", clearsOn: addDays(today, 1) }
    : { kind: "freeAgent" };
}

const COMPOSITE: Readonly<Record<string, readonly string[]>> = {
  G: ["PG", "SG"],
  F: ["SF", "PF"],
};

function matches(player: FixturePlayer, query: PlayerListQuery): boolean {
  const owned = teamOf(player.number) !== null;
  const status =
    query.status === "owned"
      ? owned
      : query.status === "waivers"
        ? isOnWaivers(player.number)
        : !owned;
  const wanted = query.position ? (COMPOSITE[query.position] ?? [query.position]) : null;
  const position = wanted === null || player.player.positions.some((p) => wanted.includes(p));
  const search =
    query.search === undefined ||
    player.player.name.toLowerCase().includes(query.search.toLowerCase());
  return status && position && search;
}

/** Each recent period's step through the pool, so it ranks the pool in another fixed order. */
const PERIOD_STEP: Readonly<Record<Exclude<StatPeriod, "season">, number>> = {
  last7: 389,
  last30: 97,
};

/** Yahoo's rankings, as fixed orders over the pool: overall, and actual over a period. */
function rankKey(player: FixturePlayer, sort: PlayerListQuery["sort"], period: StatPeriod): number {
  if (sort === "overallRank") {
    return (player.number * 7919) % 10007;
  }
  return period === "season" ? player.number : (player.number * PERIOD_STEP[period]) % 100003;
}

/** The pool in one ranking's order. */
function rankedPool(game: string, sort: PlayerListQuery["sort"], period: StatPeriod) {
  return allPlayers(game).sort((a, b) => rankKey(a, sort, period) - rankKey(b, sort, period));
}

/** Made-up rostered %; one player in 10 has none, as Yahoo leaves it out under 1%. */
export function rosteredPercent(playerNumber: number): number | null {
  return playerNumber % 10 === 0 ? null : (playerNumber % 97) + 1;
}

/**
 * One page of the pool, filtered and sorted like Yahoo's list. Like Yahoo's,
 * the rank is the season one whatever period orders the page.
 */
export function playerPage(league: string, query: PlayerPoolQuery, today: string): PlayerPage {
  const game = league.slice(0, league.indexOf("."));
  // Yahoo ranks the whole pool, so a filtered page's ranks have gaps.
  const seasonRank = new Map(
    rankedPool(game, query.sort, "season").map((player, index) => [player.number, index + 1])
  );
  const page = rankedPool(game, query.sort, query.rankPeriod ?? "season")
    .filter((player) => matches(player, query))
    .slice(query.start, query.start + PLAYER_PAGE_SIZE);
  return {
    start: query.start,
    hasMore: page.length === PLAYER_PAGE_SIZE,
    players: page.map((player) => ({
      player: player.player,
      ownership: ownershipOf(league, player.number, today),
      rostered: {
        week: CURRENT_WEEK,
        percent: rosteredPercent(player.number),
        change: (player.number % 7) - 3,
      },
      // About one player in 11 has no Yahoo rank, as for one Yahoo hasn't ranked yet.
      rank: player.number % 11 === 0 ? null : (seasonRank.get(player.number) ?? null),
    })),
  };
}

/** The team's two moves: an add/drop on the swap date and a waiver claim four days before. */
export function teamMoves(league: string, team: number, today: string): Transactions {
  const game = league.slice(0, league.indexOf("."));
  const teamKey = `${league}.t.${team}`;
  return {
    teamKey,
    transactions: [
      {
        transactionKey: `${league}.tr.${team * 10 + 2}`,
        kind: "addDrop",
        at: `${swapDate(today)}T18:00:00.000Z`,
        waiverBid: null,
        players: [
          {
            playerKey: rosterPlayer(game, team, ADDED_SLOT).player.playerKey,
            move: "add",
            from: { kind: "freeAgents" },
            to: { kind: "team", teamKey },
          },
          {
            playerKey: droppedPlayer(game, team).player.playerKey,
            move: "drop",
            from: { kind: "team", teamKey },
            to: { kind: "waivers" },
          },
        ],
      },
      {
        transactionKey: `${league}.tr.${team * 10 + 1}`,
        kind: "add",
        at: `${addDays(swapDate(today), -4)}T09:00:00.000Z`,
        waiverBid: 4,
        players: [
          {
            playerKey: rosterPlayer(game, team, CLAIMED_SLOT).player.playerKey,
            move: "add",
            from: { kind: "waivers" },
            to: { kind: "team", teamKey },
          },
        ],
      },
    ],
  };
}

function pendingPlayer({ player }: FixturePlayer) {
  return { playerKey: player.playerKey, name: player.name };
}

/**
 * The team's pending moves: a claim on the next team's dropped player that
 * drops its slot-13 player, and a trade the next team proposed this morning.
 */
export function pendingMoves(league: string, team: number, today: string): PendingMoves {
  const game = league.slice(0, league.indexOf("."));
  const next = (team % FIXTURE_TEAM_COUNT) + 1;
  const teamKey = `${league}.t.${team}`;
  const nextKey = `${league}.t.${next}`;
  return {
    teamKey,
    waiverClaims: [
      {
        transactionKey: `${league}.w.c.${team}_${droppedPlayer(game, next).number}`,
        status: "pending",
        add: pendingPlayer(droppedPlayer(game, next)),
        drop: pendingPlayer(rosterPlayer(game, team, 13)),
        faabBid: 7,
        priority: team,
        processesOn: addDays(today, 1),
      },
    ],
    trades: [
      {
        transactionKey: `${league}.pt.${team}`,
        status: "proposed",
        proposedAt: `${today}T14:00:00.000Z`,
        proposer: { teamKey: nextKey, teamName: teamName(next) },
        receiver: { teamKey, teamName: teamName(team) },
        userCanRespond: true,
        note: null,
        players: [
          { ...pendingPlayer(rosterPlayer(game, next, 12)), from: nextKey, to: teamKey },
          { ...pendingPlayer(rosterPlayer(game, team, 12)), from: teamKey, to: nextKey },
        ],
      },
    ],
  };
}

function named(place: Transactions["transactions"][number]["players"][number]["from"]): NamedPlace {
  return place.kind === "team"
    ? { ...place, teamName: teamName(Number(place.teamKey.split(".t.")[1])) }
    : place;
}

function nameOf(names: ReadonlyMap<string, string>, playerKey: string): string {
  const name = names.get(playerKey);
  if (name === undefined) {
    throw new Error(`The fixture league has no player ${playerKey}`);
  }
  return name;
}

/** Every team's two moves (or one team's), newest first, a page at a time, with names. */
export function leagueMoves(
  league: string,
  query: TransactionQuery,
  today: string
): TransactionPage {
  const game = league.slice(0, league.indexOf("."));
  const names = new Map(allPlayers(game).map(({ player }) => [player.playerKey, player.name]));
  const teams =
    query.teamKey === null
      ? Array.from({ length: FIXTURE_TEAM_COUNT }, (_, index) => index + 1)
      : [Number(query.teamKey.split(".t.")[1])];
  const moves = teams
    .flatMap((team) => teamMoves(league, team, today).transactions)
    .filter(
      (move) => query.types === "all" || (move.kind === "trade") === (query.types === "trades")
    )
    .sort(
      (a, b) =>
        Date.parse(b.at) - Date.parse(a.at) || a.transactionKey.localeCompare(b.transactionKey)
    )
    .map((move) => ({
      ...move,
      players: move.players.map((player) => ({
        ...player,
        name: nameOf(names, player.playerKey),
        from: named(player.from),
        to: named(player.to),
      })),
    }));
  const end = query.start + TRANSACTION_PAGE_SIZE;
  return {
    start: query.start,
    nextStart: moves.length > end ? end : null,
    transactions: moves.slice(query.start, end),
  };
}

/** The slots each team filled at the draft; the others came later. */
const DRAFTED_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13];

/** A snake draft: each round reverses the order of the one before. */
export function snakeDraft(league: string): Draft {
  const game = league.slice(0, league.indexOf("."));
  const picks = DRAFTED_SLOTS.flatMap((slot, index) => {
    const round = index + 1;
    return Array.from({ length: FIXTURE_TEAM_COUNT }, (_, position) => {
      const team = round % 2 === 1 ? position + 1 : FIXTURE_TEAM_COUNT - position;
      return {
        pick: index * FIXTURE_TEAM_COUNT + position + 1,
        round,
        teamKey: `${league}.t.${team}`,
        playerKey: rosterPlayer(game, team, slot).player.playerKey,
        cost: null,
      };
    });
  });
  return { isAuction: false, picks };
}

/** Monday-to-Sunday weeks, numbered so today falls in week 5. */
export function scoringWeeks(today: string): Weeks {
  const current = mondayOf(today);
  return {
    weeks: Array.from({ length: WEEK_COUNT }, (_, index) => {
      const start = addDays(current, (index + 1 - CURRENT_WEEK) * 7);
      return { week: index + 1, start, end: addDays(start, 6) };
    }),
  };
}
