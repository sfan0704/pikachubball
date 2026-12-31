/**
 * The daily report's rules on an NBA team's rotation (FAN-227): whose minutes
 * are rising or falling, who moved between starting and the bench, and which
 * regular was out when a teammate gained.
 */
import { allOf, checked, known, type Check, type Condition } from "./report-check";
import { REPORT_CUTOFFS } from "./report-cutoffs";
import {
  minutesOf,
  minutesTrendCheck,
  normalMinutes,
  previousGame,
  roleChangeCheck,
  trendWindow,
  type GameWindow,
  type MinutesTrendNumbers,
  type ReportGame,
  type RoleChangeNumbers,
} from "./report-minutes";
import { appearance, missing, type StatValue } from "./stat-value";

/** One player of an NBA team, with the game log the rules read. */
export interface RotationPlayer {
  readonly playerKey: string;
  /** Eligible positions, for example ["PG", "SG"]. */
  readonly positions: readonly string[];
  readonly log: readonly ReportGame[];
}

/** A regular who was out, and their normal minutes before that. */
export interface TeammateOut {
  readonly playerKey: string;
  readonly normalMinutes: number | null;
}

/** The numbers behind the teammate-out check. */
export interface TeammateOutNumbers {
  /** The games checked, oldest first. */
  readonly outOn: readonly string[];
  /** The game before those, which the teammate played. */
  readonly playedOn: string;
  readonly teammates: readonly TeammateOut[];
}

const samePosition = (one: RotationPlayer, other: RotationPlayer) =>
  one.positions.some((position) => other.positions.includes(position));

/** Whether a player played on a date; null when Yahoo sent no line for that game. */
function playedOn({ log }: RotationPlayer, date: string): Condition {
  const game = log.find((entry) => entry.date === date);
  if (game === undefined) {
    return false;
  }
  const kind = appearance(game.line);
  return kind === "unavailable" ? null : kind === "played";
}

const not = (condition: Condition): Condition => (condition === null ? null : !condition);

/** Whether a teammate is a regular who played just before the window and in none of its games. */
function wasOut(teammate: RotationPlayer, { dates, before }: GameWindow): Condition {
  const normal = normalMinutes(teammate.log, dates[0]);
  return allOf([
    // Too few games is a measured no: they weren't a regular yet.
    normal.games >= REPORT_CUTOFFS.normalMinutesMinGames,
    known(normal.median, REPORT_CUTOFFS.regularMinutes, (usual, cutoff) => usual >= cutoff),
    playedOn(teammate, before),
    ...dates.map((date) => not(playedOn(teammate, date))),
  ]);
}

/**
 * Teammate out: a regular who shares a position with the player played just
 * before the games checked and missed all of them. Tested on this season's box
 * scores (FAN-227), it goes with a rise or a move into the starting five far
 * more often than chance, but most absences lead to neither, so it is
 * evidence, not proof. A teammate coming back explained no more than chance
 * and is not a rule.
 */
export function teammateOutCheck(
  player: RotationPlayer,
  team: readonly RotationPlayer[],
  window: GameWindow
): Check<TeammateOutNumbers> {
  const answers = team
    .filter((mate) => mate.playerKey !== player.playerKey && samePosition(player, mate))
    .map((mate) => ({ mate, out: wasOut(mate, window) }));
  const out = answers.filter((answer) => answer.out === true);
  const unknown = answers.some((answer) => answer.out === null);
  return checked(out.length > 0 ? true : unknown ? null : false, {
    outOn: window.dates,
    playedOn: window.before,
    teammates: out.map(({ mate }) => ({
      playerKey: mate.playerKey,
      normalMinutes: normalMinutes(mate.log, window.dates[0]).median,
    })),
  });
}

/** The numbers behind a role change: both games, with the minutes in each. */
export interface RotationRoleNumbers extends RoleChangeNumbers {
  readonly date: string;
  readonly minutes: number | null;
  readonly previousDate: string | null;
  readonly previousMinutes: number | null;
}

/** What the rules say about one player as of their team's latest game. */
export interface RotationFindings {
  readonly minutesTrend: Check<MinutesTrendNumbers>;
  readonly roleChange: Check<RotationRoleNumbers>;
  /** The teammate check on a rise in minutes; null when they aren't rising. */
  readonly risingTeammateOut: Check<TeammateOutNumbers> | null;
  /** The teammate check on a move into the starting five; null without one. */
  readonly startingTeammateOut: Check<TeammateOutNumbers> | null;
}

/** Whether a player started a game; null when that isn't known. */
export type StartedOn = (playerKey: string, date: string) => StatValue<boolean> | null;

/** An NBA team's latest finished game up to `date`, from its players' logs; null with none. */
export function latestGameDate(team: readonly RotationPlayer[], date: string): string | null {
  return team
    .flatMap(({ log }) => log)
    .filter((game) => game.state.kind === "final" && game.date <= date)
    .reduce<string | null>(
      (latest, game) => (latest === null || game.date > latest ? game.date : latest),
      null
    );
}

/** The team's rotation in a game: those who played in it, or whose line is unknown. */
export function rotationOn(team: readonly RotationPlayer[], date: string): RotationPlayer[] {
  return team.filter((player) => playedOn(player, date) !== false);
}

/** The role change between a player's game and the one they played before it, with the minutes in both. */
function roleCheck(
  { playerKey, log }: RotationPlayer,
  date: string,
  previous: ReportGame | null,
  startedOn: StartedOn
): Check<RotationRoleNumbers> {
  const game = log.find((entry) => entry.date === date);
  const { result, numbers } = roleChangeCheck(
    startedOn(playerKey, date) ?? missing("unavailable"),
    previous === null ? null : startedOn(playerKey, previous.date)
  );
  return {
    result,
    numbers: {
      ...numbers,
      date,
      minutes: game === undefined ? null : minutesOf(game),
      previousDate: previous?.date ?? null,
      previousMinutes: previous === null ? null : minutesOf(previous),
    },
  };
}

/** Every rotation rule on one player of the team's latest game. */
export function rotationFindings(
  player: RotationPlayer,
  team: readonly RotationPlayer[],
  date: string,
  startedOn: StartedOn
): RotationFindings {
  const { log } = player;
  const previous = previousGame(log, date);
  const minutesTrend = minutesTrendCheck(log, date);
  const roleChange = roleCheck(player, date, previous, startedOn);
  const rising = minutesTrend.numbers.direction === "up" ? trendWindow(log, date) : null;
  const movedUp = roleChange.result === "yes" && roleChange.numbers.started === true;
  return {
    minutesTrend,
    roleChange,
    risingTeammateOut: rising === null ? null : teammateOutCheck(player, team, rising),
    startingTeammateOut:
      movedUp && previous !== null
        ? teammateOutCheck(player, team, { dates: [date], before: previous.date })
        : null,
  };
}
