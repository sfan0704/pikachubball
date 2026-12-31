/**
 * The daily report's player sections (FAN-221): the user's players and this
 * week's opponent's, in one format, for the last finished NBA day.
 */
import type { GameLogsResponse } from "../../../shared/api/daily-stats";
import {
  appearance,
  opponentOf,
  perGameAverages,
  playerFindings,
  previousGame,
  recentBaseline,
  reportLast14,
  totalsFromGames,
  unusualGame,
  type CauseFinding,
  type FoulsAndStart,
  type LeagueCategory,
  type PeriodTotals,
  type PlayerFindings,
  type StatValue,
} from "../../../shared/domain";
import { getTeamDay, type DailyStatsAccess } from "../../services/daily-stats-service";
import type { ToolContext } from "../agent-tool";
import { gamesOnDate, readGameLogs, type GameLogsRead, type GamesOnDate } from "../game-logs";
import { minutesPerGameValue, readPeriodTotals } from "../period-totals";
import {
  findingFact,
  RULES_SOURCE,
  yahooFact,
  type FactStatus,
  type ReportRequest,
  type ReportSection,
  type SectionResult,
} from "../report-section";
import { categoryValues, lineValues, missingReason } from "../tool-values";
import { foulsAndStartsReads } from "./report-facts-reads";
import { rosterKeys, rosterOn } from "./team-day-players";

/** One game of a player's log, with their minutes and line in it. */
type LoggedPlayerGame = GameLogsResponse["players"][number]["games"][number];

type RosterRow = ReturnType<typeof rosterOn>[number];

/** A player who played on the report date, with that game and their whole log. */
interface Played {
  readonly playerKey: string;
  readonly log: readonly LoggedPlayerGame[];
  readonly game: LoggedPlayerGame;
}

/** Fouls and starts by date, then by player key. */
type FactsByDate = ReadonlyMap<string, ReadonlyMap<string, FoulsAndStart>>;

/** The players whose game on the report date is final and who played in it. */
function whoPlayed(logs: GameLogsRead, games: GamesOnDate): Played[] {
  return [...logs.byPlayer.values()].flatMap(({ playerKey, games: log }) => {
    const game = games.byPlayer.get(playerKey);
    return game?.state.kind === "final" && appearance(game.line) === "played"
      ? [{ playerKey, log, game }]
      : [];
  });
}

/** Fouls and starts behind the rules for everyone who played; one failed read fails the section. */
async function readFacts(access: DailyStatsAccess, leagueKey: string, played: readonly Played[]) {
  const games = played.map(({ playerKey, log, game }) => ({ playerKey, log, date: game.date }));
  const reads = await Promise.all(foulsAndStartsReads(access, leagueKey, games));
  const byDate: FactsByDate = new Map(
    reads.map((read) => [
      read.date,
      new Map(read.players.map((player) => [player.playerKey, player])),
    ])
  );
  return { fetchedAt: reads.map((read) => read.fetchedAt), byDate };
}

/** A value Yahoo sent, or null with why there is none. */
function valueOut<T>(value: StatValue<T>) {
  return value.kind === "value"
    ? { value: value.value }
    : { value: null, reason: missingReason(value.kind) };
}

/** A period's games, minutes and averages, the numbers behind the sell-high signal. */
function periodOut(totals: PeriodTotals, categories: readonly LeagueCategory[]) {
  return {
    gamesPlayed: totals.gamesPlayed,
    minutesPerGame: minutesPerGameValue(totals),
    averages: categoryValues(perGameAverages(totals, categories), categories),
  };
}

/** The causes that matched. Only a match is verified: with none, nothing checked explains the game. */
function causeOut(id: string, { result, causes, notChecked }: CauseFinding) {
  const status: FactStatus = result === "verified" ? "verified" : "not-checked";
  return { id, source: RULES_SOURCE, status, result, causes, notChecked };
}

/** Every finding as a fact of its own. */
function findingsOut(playerKey: string, findings: PlayerFindings) {
  return {
    blowout: findingFact(`${playerKey}.blowout`, findings.blowout),
    foulTrouble: findingFact(`${playerKey}.foulTrouble`, findings.foulTrouble),
    roleChange: findingFact(`${playerKey}.roleChange`, findings.roleChange),
    cause: causeOut(`${playerKey}.cause`, findings.cause),
    minutesTrend: findingFact(`${playerKey}.minutesTrend`, findings.minutesTrend),
    sellHigh: findingFact(`${playerKey}.sellHigh`, findings.sellHigh),
  };
}

/** What the section read about the players who played, beside their rosters and logs. */
interface PlayedReads {
  readonly facts: FactsByDate;
  readonly season: ReadonlyMap<string, PeriodTotals>;
  readonly categories: readonly LeagueCategory[];
  readonly forScreen: boolean;
}

/** An entry every read answers for; the reads fail on a player Yahoo leaves out, so none is a bug. */
function entryOf<T>(entries: ReadonlyMap<string, T> | undefined, playerKey: string): T {
  const entry = entries?.get(playerKey);
  if (entry === undefined) {
    throw new Error(`The daily report read nothing for player ${playerKey}`);
  }
  return entry;
}

/** What only the Analytics screen shows: the game against the last 30 days, which end the day before it. */
function nightOut({ log, game }: Played, categories: readonly LeagueCategory[]) {
  const baseline = recentBaseline(log, game.date);
  return {
    night:
      baseline === null
        ? null
        : {
            ...unusualGame(game.line, baseline, categories),
            last30: periodOut(baseline, categories),
          },
  };
}

/** One player who played: their line, their form and every finding. */
function playedOut(row: RosterRow, played: Played, reads: PlayedReads) {
  const { log, game } = played;
  // The stats come from the game log, like the findings, so the two can't disagree.
  const { playerKey, stats: _dayStats, injury, game: gameOut, ...identity } = row;
  const { categories } = reads;
  const facts = entryOf(reads.facts.get(game.date), playerKey);
  const season = entryOf(reads.season, playerKey);
  const previous = previousGame(log, game.date);
  const startedPrevious =
    previous === null ? null : entryOf(reads.facts.get(previous.date), playerKey).started;
  const last14Dates = reportLast14(game.date);
  return {
    playerKey,
    ...identity,
    injury: yahooFact(`${playerKey}.injury`, { tag: injury ?? null }),
    line: yahooFact(`${playerKey}.line`, {
      game: gameOut,
      minutes: valueOut(game.minutes),
      stats: lineValues(game.line, categories),
      fouls: valueOut(facts.fouls),
      fouledOut: valueOut(facts.fouledOut),
      startedGame: valueOut(facts.started),
    }),
    form: yahooFact(`${playerKey}.form`, {
      season: periodOut(season, categories),
      last14: { ...last14Dates, ...periodOut(totalsFromGames(log, last14Dates), categories) },
    }),
    findings: findingsOut(
      playerKey,
      playerFindings({ log, game, facts, startedPrevious, season }, categories)
    ),
    ...(reads.forScreen ? nightOut(played, categories) : {}),
  };
}

/** A player on the roster who didn't play, with why and Yahoo's injury tag. */
function notPlayedOut(row: RosterRow, game: LoggedPlayerGame | null) {
  const kind = game === null ? "noGame" : appearance(game.line);
  return {
    playerKey: row.playerKey,
    name: row.name,
    nbaTeam: row.nbaTeam,
    selectedPosition: row.selectedPosition,
    reason: missingReason(kind === "played" ? "unavailable" : kind),
    injury: yahooFact(`${row.playerKey}.injury`, { tag: row.injury ?? null }),
  };
}

/** The finished games up to the report date: the only part of a log the report uses. */
function finishedLogs(logs: GameLogsRead, date: string) {
  return [...logs.byPlayer.values()].map(({ playerKey, games }) => ({
    playerKey,
    games: games.filter((game) => game.state.kind === "final" && game.date <= date),
  }));
}

/** A team's players on the report date: who played, with findings, and who didn't. */
async function teamSection(
  teamKey: string,
  { leagueKey, reportDate, table, forScreen }: ReportRequest,
  context: ToolContext
): Promise<SectionResult> {
  const access = context.dailyStats();
  const categories = table.settings.categories;
  const day = await getTeamDay(access, leagueKey, teamKey, reportDate);
  const logs = await readGameLogs(access, leagueKey, rosterKeys([day]));
  const games = gamesOnDate(logs, reportDate);
  const played = whoPlayed(logs, games);
  const keys = played.map(({ playerKey }) => playerKey);
  const [facts, season] = await Promise.all([
    readFacts(access, leagueKey, played),
    keys.length === 0
      ? null
      : readPeriodTotals(access, leagueKey, { period: "season", today: context.today() }, keys),
  ]);
  const reads = {
    facts: facts.byDate,
    season: season?.byPlayer ?? new Map(),
    categories,
    forScreen,
  };
  const playedByKey = new Map(played.map((player) => [player.playerKey, player]));
  // The injury tag is today's whatever the date, and the report says so.
  const rows = rosterOn(day, games, categories, true);
  return {
    fetchedAt: [
      day.fetchedAt,
      ...logs.fetchedAt,
      ...facts.fetchedAt,
      ...(season ? [season.fetchedAt] : []),
    ],
    data: {
      roster: day.players,
      logs: finishedLogs(logs, reportDate),
      facts: [...facts.byDate].map(([date, players]) => [date, [...players.values()]]),
      season: [...reads.season],
    },
    body: {
      // Yahoo leaves a team without a pairing out of the week's table, name and all.
      team: {
        teamKey,
        teamName: table.teams.find((team) => team.teamKey === teamKey)?.teamName ?? null,
      },
      players: rows.flatMap((row) => {
        const player = playedByKey.get(row.playerKey);
        return player ? [playedOut(row, player, reads)] : [];
      }),
      notPlayed: rows
        .filter((row) => !playedByKey.has(row.playerKey))
        .map((row) => notPlayedOut(row, games.byPlayer.get(row.playerKey) ?? null)),
    },
  };
}

/** `my_players`: the user's own team. */
export const myPlayersSection: ReportSection = (request, context) =>
  teamSection(request.teamKey, request, context);

/** `opponent_players`: this week's opponent, in the same format; no team in a week without one. */
export const opponentPlayersSection: ReportSection = async (request, context) => {
  const opponent = opponentOf(request.table, request.teamKey);
  return opponent === null
    ? {
        fetchedAt: [],
        data: null,
        body: {
          team: null,
          players: [],
          notPlayed: [],
          message: "The user has no opponent this scoring week, so there are no players to report.",
        },
      }
    : teamSection(opponent, request, context);
};
