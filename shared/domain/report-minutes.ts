/**
 * The daily report's rules on why a player's minutes moved (FAN-220): blowout,
 * foul trouble, role change and minutes trend. A match shows what happened
 * that night; it doesn't prove that was the only reason.
 */
import type { GameState } from "./game-state";
import { MINUTES_STAT_ID } from "./recent-form";
import { allOf, checked, known, type Check } from "./report-check";
import { REPORT_CUTOFFS } from "./report-cutoffs";
import { median } from "./skipped-weeks";
import { appearance, statOf, type StatLine, type StatValue } from "./stat-value";

/** One game of a player's log, with its score and the player's line (minutes included). */
export interface ReportGame {
  /** US Eastern date, YYYY-MM-DD. */
  readonly date: string;
  readonly state: GameState;
  readonly line: StatLine;
}

/** A player's normal minutes before a date: the median of their recent close games. */
export interface NormalMinutes {
  /** Null with too few close games, or when one's minutes are unknown. */
  readonly median: number | null;
  /** How many close games it is taken over. */
  readonly games: number;
}

/** A finished game's points between the teams; null when it isn't final. */
function marginOf({ state }: ReportGame): number | null {
  return state.kind === "final" ? Math.abs(state.ownScore - state.opponentScore) : null;
}

/** The minutes played in a game; null when unknown or not played. */
export function minutesOf(game: ReportGame): number | null {
  const minutes = statOf(game.line, MINUTES_STAT_ID);
  return minutes.kind === "value" ? minutes.value : null;
}

/**
 * The finished games the player played, oldest first. Games sat out are left
 * out; one whose line is unknown stays, with unknown minutes, so it can't be
 * passed over as if it had never been played.
 */
function finishedGames<Game extends ReportGame>(log: readonly Game[]): Game[] {
  return log
    .filter((game) => {
      const kind = appearance(game.line);
      return game.state.kind === "final" && (kind === "played" || kind === "unavailable");
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** The finished games decided by less than a blowout, oldest first. */
function closeGames(log: readonly ReportGame[]): ReportGame[] {
  return finishedGames(log).filter(
    (game) => known(marginOf(game), REPORT_CUTOFFS.blowoutMargin, (a, b) => a < b) === true
  );
}

/** Each number, or null when any is unknown. */
function allKnown(values: readonly (number | null)[]): number[] | null {
  const measured = values.filter((value) => value !== null);
  return measured.length === values.length ? measured : null;
}

/** The median minutes of the last close games of a list. */
function normalOf(close: readonly ReportGame[]): NormalMinutes {
  const recent = close.slice(-REPORT_CUTOFFS.normalMinutesGames);
  const minutes = allKnown(recent.map(minutesOf));
  const enough = recent.length >= REPORT_CUTOFFS.normalMinutesMinGames;
  return { median: enough && minutes !== null ? median(minutes) : null, games: recent.length };
}

/** A player's normal minutes going into `date`: only games before it, blowouts left out. */
export function normalMinutes(log: readonly ReportGame[], date: string): NormalMinutes {
  return normalOf(closeGames(log).filter((game) => game.date < date));
}

/** The minutes behind a check: the game's, and the player's normal before it. */
interface MinutesNumbers {
  readonly minutes: number | null;
  readonly normalMinutes: number | null;
  readonly normalGames: number;
}

function minutesNumbers(game: ReportGame, normal: NormalMinutes): MinutesNumbers {
  return {
    minutes: minutesOf(game),
    normalMinutes: normal.median,
    normalGames: normal.games,
  };
}

/** Whether the minutes were short of normal by the cut-off or more. */
const wereShort = ({ minutes, normalMinutes: usual }: MinutesNumbers) =>
  known(minutes, usual, (played, normal) => normal - played >= REPORT_CUTOFFS.shortMinutes);

/** The numbers behind the blowout check; the margin counts either way, won or lost. */
export interface BlowoutNumbers extends MinutesNumbers {
  readonly margin: number | null;
}

/** Blowout: the game was decided by the cut-off or more, and the player's minutes were short of normal. */
export function blowoutCheck(game: ReportGame, normal: NormalMinutes): Check<BlowoutNumbers> {
  const numbers = { margin: marginOf(game), ...minutesNumbers(game, normal) };
  const lopsided = known(
    numbers.margin,
    REPORT_CUTOFFS.blowoutMargin,
    (margin, cutoff) => margin >= cutoff
  );
  return checked(allOf([lopsided, wereShort(numbers)]), numbers);
}

/** A player's fouls and start on one date, as Yahoo reports them. */
export interface FoulsAndStart {
  readonly fouls: StatValue<number>;
  readonly fouledOut: StatValue<boolean>;
  readonly started: StatValue<boolean>;
}

const valueOf = <T>(value: StatValue<T>): T | null => (value.kind === "value" ? value.value : null);

/** The numbers behind the foul-trouble check. */
export interface FoulTroubleNumbers extends MinutesNumbers {
  readonly fouls: number | null;
  readonly fouledOut: boolean | null;
}

/**
 * Foul trouble: the cut-off or more fouls, and minutes short of normal. It is
 * weak evidence (FAN-219 found it under twice as often as chance), so show the
 * numbers, not a verdict. Yahoo gives the total, not the timing, so a player
 * benched early with two quick fouls isn't caught.
 */
export function foulTroubleCheck(
  game: ReportGame,
  normal: NormalMinutes,
  facts: Pick<FoulsAndStart, "fouls" | "fouledOut">
): Check<FoulTroubleNumbers> {
  const numbers = {
    fouls: valueOf(facts.fouls),
    fouledOut: valueOf(facts.fouledOut),
    ...minutesNumbers(game, normal),
  };
  const inTrouble = known(
    numbers.fouls,
    REPORT_CUTOFFS.foulTroubleFouls,
    (fouls, cutoff) => fouls >= cutoff
  );
  return checked(allOf([inTrouble, wereShort(numbers)]), numbers);
}

/** The facts behind the role-change check: whether the player started each game. */
export interface RoleChangeNumbers {
  readonly started: boolean | null;
  readonly startedPrevious: boolean | null;
}

/** The last finished game the player played before `date`, whose start the role change compares with. */
export function previousGame<Game extends ReportGame>(
  log: readonly Game[],
  date: string
): Game | null {
  return (
    finishedGames(log)
      .filter((game) => game.date < date)
      .at(-1) ?? null
  );
}

/** Role change: started after coming off the bench in the previous game played, or the reverse. */
export function roleChangeCheck(
  started: StatValue<boolean>,
  startedPrevious: StatValue<boolean> | null
): Check<RoleChangeNumbers> {
  const numbers = {
    started: valueOf(started),
    startedPrevious: startedPrevious === null ? null : valueOf(startedPrevious),
  };
  const changed =
    numbers.started === null || numbers.startedPrevious === null
      ? null
      : numbers.started !== numbers.startedPrevious;
  return checked(changed, numbers);
}

/**
 * Whether a role change can explain the player's minutes: there was one, and
 * the minutes were the cut-off or more from normal, either way. A change of
 * role with normal minutes is still a role change, but explains nothing.
 */
export function roleChangeCauseCheck(
  roleChange: Check<RoleChangeNumbers>,
  game: ReportGame,
  normal: NormalMinutes
): Check<RoleChangeNumbers & MinutesNumbers> {
  const numbers = { ...roleChange.numbers, ...minutesNumbers(game, normal) };
  const changed = roleChange.result === "not-checked" ? null : roleChange.result === "yes";
  const moved = known(
    numbers.minutes,
    numbers.normalMinutes,
    (played, usual) => Math.abs(played - usual) >= REPORT_CUTOFFS.shortMinutes
  );
  return checked(allOf([changed, moved]), numbers);
}

/** The numbers behind the minutes trend. */
export interface MinutesTrendNumbers {
  /** Which way the minutes moved; null unless there is a trend. */
  readonly direction: "up" | "down" | null;
  /** The last close games' minutes, oldest first. */
  readonly recentMinutes: readonly (number | null)[];
  /** The median of the close games before those. */
  readonly earlierMedian: number | null;
  readonly earlierGames: number;
}

/**
 * Minutes trend as of `date`: the last games in a row the player played, with
 * blowouts left out, were each the cut-off or more above their earlier
 * median, or each that far below it.
 */
export function minutesTrendCheck(
  log: readonly ReportGame[],
  date: string
): Check<MinutesTrendNumbers> {
  const close = closeGames(log).filter((game) => game.date <= date);
  const recentMinutes = close.slice(-REPORT_CUTOFFS.trendGames).map(minutesOf);
  const earlier = normalOf(close.slice(0, -REPORT_CUTOFFS.trendGames));
  const enough = recentMinutes.length === REPORT_CUTOFFS.trendGames;
  const usual = earlier.median;
  const every = (moved: (minutes: number, usual: number) => boolean) =>
    allOf([enough ? true : null, ...recentMinutes.map((minutes) => known(minutes, usual, moved))]);
  const up = every((minutes, normal) => minutes - normal >= REPORT_CUTOFFS.trendMinutes);
  const down = every((minutes, normal) => normal - minutes >= REPORT_CUTOFFS.trendMinutes);
  const numbers = (direction: MinutesTrendNumbers["direction"]) => ({
    direction,
    recentMinutes,
    earlierMedian: usual,
    earlierGames: earlier.games,
  });
  if (up === true || down === true) {
    return checked(true, numbers(up === true ? "up" : "down"));
  }
  return checked(up === null || down === null ? null : false, numbers(null));
}

/** The games a finding rests on, and the last one before them. */
export interface GameWindow {
  /** The dates of the games, oldest first. */
  readonly dates: readonly string[];
  readonly before: string;
}

/** The games a minutes trend as of `date` rests on, and the close game before them; null with too few. */
export function trendWindow(log: readonly ReportGame[], date: string): GameWindow | null {
  const dates = closeGames(log)
    .map((game) => game.date)
    .filter((played) => played <= date);
  const before = dates.at(-REPORT_CUTOFFS.trendGames - 1);
  return before === undefined ? null : { dates: dates.slice(-REPORT_CUTOFFS.trendGames), before };
}

/** The causes the report can verify from box scores. */
export type CauseName = "blowout" | "foul-trouble" | "role-change" | "teammate";

/** Which causes matched, and which couldn't be checked. */
export interface CauseFinding {
  readonly result: "verified" | "no-verified-cause";
  readonly causes: readonly CauseName[];
  readonly notChecked: readonly CauseName[];
}

/**
 * The causes that matched; with none, "no verified cause", never a guess. A
 * role change goes in as a cause (`roleChangeCauseCheck`), not as a finding. The
 * teammate effect is always "not checked" here: it needs the game logs of the
 * player's NBA teammates, which only the rotations section reads
 * (`teammateOutCheck`).
 */
export function findCause(
  checks: Readonly<Record<Exclude<CauseName, "teammate">, Check<object>>>
): CauseFinding {
  const all: readonly (readonly [CauseName, Check<object>])[] = [
    ["blowout", checks.blowout],
    ["foul-trouble", checks["foul-trouble"]],
    ["role-change", checks["role-change"]],
  ];
  const named = (result: Check<object>["result"]) =>
    all.filter(([, check]) => check.result === result).map(([name]) => name);
  const causes = named("yes");
  return {
    result: causes.length > 0 ? "verified" : "no-verified-cause",
    causes,
    notChecked: [...named("not-checked"), "teammate"],
  };
}
