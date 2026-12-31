/**
 * What the report says about one player: why the game was unlike their usual
 * ones, and the list of everything checked. The rules themselves are in
 * shared/domain; this only puts their answers and numbers into words.
 */
import type { ReportedPlayer } from "@shared/api/daily-report";
import { isShootingHot, REPORT_CUTOFFS } from "@shared/domain";
import { countText, isUnchecked, minutesText, usualMinutesText } from "./report-text";

type Findings = ReportedPlayer["findings"];

/** One reason beside a player's name: "blowout", "5 fouls", "min" with an arrow. */
export interface GameCause {
  readonly text: string;
  /** Which way the arrow after it points. */
  readonly direction: "up" | "down" | null;
}

function minutesCause(
  cause: Findings["cause"]["causes"][number],
  { foulTrouble, roleChange }: Findings
): string {
  switch (cause) {
    case "blowout":
      return "blowout";
    case "foul-trouble":
      return countText(foulTrouble.numbers.fouls ?? 0, "foul");
    case "role-change":
      return roleChange.numbers.started ? "starting" : "benched";
  }
}

/** Whether the minutes were far from normal and no check explains them. */
function isUnexplained({ line, findings }: ReportedPlayer): boolean {
  const minutes = line.minutes.value;
  const normal = findings.blowout.numbers.normalMinutes;
  return (
    minutes !== null && normal !== null && Math.abs(minutes - normal) >= REPORT_CUTOFFS.shortMinutes
  );
}

/** Whether the player shoots well above their season over the last 14 days; null when it can't be told. */
function hotShooting({ form }: ReportedPlayer) {
  return isShootingHot(form.season, form.last14);
}

/** Every reason found, the one about this game first. Empty for a game with nothing to explain. */
export function gameCauses(player: ReportedPlayer): GameCause[] {
  const { findings } = player;
  const { cause, minutesTrend } = findings;
  const plain = (text: string): GameCause => ({ text, direction: null });
  const causes = cause.causes.map((name) => plain(minutesCause(name, findings)));
  if (minutesTrend.result === "yes" && minutesTrend.numbers.direction !== null) {
    causes.push({ text: "min", direction: minutesTrend.numbers.direction });
  }
  if (hotShooting(player) === true) {
    causes.push(plain("hot 14 days"));
  }
  return causes.length === 0 && isUnexplained(player) ? [plain("unexplained")] : causes;
}

/** One line of "What was checked". */
export interface CheckLine {
  readonly label: string;
  readonly result: Findings["blowout"]["result"];
  /** The numbers behind the answer, or why there is none. */
  readonly detail: string;
}

const FEW_CLOSE_GAMES = `Needs ${REPORT_CUTOFFS.normalMinutesMinGames} earlier close games`;

function blowoutDetail(check: Findings["blowout"]): string {
  const { result, numbers } = check;
  if (numbers.margin === null) {
    return "The final score is missing";
  }
  if (isUnchecked(check)) {
    return numbers.normalMinutes === null ? FEW_CLOSE_GAMES : "The minutes are missing";
  }
  const lopsided = result === "no" && numbers.margin >= REPORT_CUTOFFS.blowoutMargin;
  return `${numbers.margin}-point game${lopsided ? ", but not short of minutes" : ""}`;
}

function foulDetail(check: Findings["foulTrouble"]): string {
  const { numbers } = check;
  if (numbers.fouls === null) {
    return "The fouls are missing";
  }
  if (isUnchecked(check)) {
    return numbers.normalMinutes === null ? FEW_CLOSE_GAMES : "The minutes are missing";
  }
  return countText(numbers.fouls, "foul");
}

function roleDetail(check: Findings["roleChange"]): string {
  const { result, numbers } = check;
  if (isUnchecked(check)) {
    return "Who started this game or the one before is missing";
  }
  if (result === "yes") {
    return numbers.started
      ? "Started this game, not the one before"
      : "Started the game before, not this one";
  }
  return numbers.started ? "Started both this game and the last" : "Off the bench in both games";
}

function trendDetail(check: Findings["minutesTrend"]): string {
  const { numbers } = check;
  const { recentMinutes, earlierMedian, earlierGames } = numbers;
  if (isUnchecked(check)) {
    const enough =
      recentMinutes.length === REPORT_CUTOFFS.trendGames &&
      earlierGames >= REPORT_CUTOFFS.normalMinutesMinGames;
    return enough ? "Some games' minutes are missing" : FEW_CLOSE_GAMES;
  }
  return `${recentMinutes.map(minutesText).join(", ")} min; ${usualMinutesText(earlierMedian)} before`;
}

function hotLine(player: ReportedPlayer): CheckLine {
  const { season, last14 } = player.form;
  const hot = hotShooting(player);
  const efficiency = (value: number | null) => value?.toFixed(2) ?? "unknown";
  return {
    label: "Hot 14 days",
    result: hot === null ? "not-checked" : hot ? "yes" : "no",
    detail: `${efficiency(last14.shootingEfficiency)} points per shot in ${countText(last14.gamesPlayed, "game")}, ${efficiency(season.shootingEfficiency)} this season`,
  };
}

/** Everything the report checks about a player, each with its answer and the numbers behind it. */
export function checkLines(player: ReportedPlayer): CheckLine[] {
  const { blowout, foulTrouble, roleChange, minutesTrend } = player.findings;
  return [
    { label: "Blowout", result: blowout.result, detail: blowoutDetail(blowout) },
    { label: "Foul trouble", result: foulTrouble.result, detail: foulDetail(foulTrouble) },
    { label: "Role change", result: roleChange.result, detail: roleDetail(roleChange) },
    { label: "Minutes trend", result: minutesTrend.result, detail: trendDetail(minutesTrend) },
    hotLine(player),
    { label: "Teammates", result: "not-checked", detail: "Who was out or back isn't read" },
  ];
}

/** "L 118–120 @ IND"; just the opponent while the score is missing. */
export function reportGameText(game: ReportedPlayer["line"]["game"]): string {
  if (game === null) {
    return "";
  }
  const opponent = `${game.home ? "vs" : "@"} ${game.opponent}`;
  return game.result === undefined || game.score === undefined
    ? opponent
    : `${game.result} ${game.score.replace("-", "–")} ${opponent}`;
}
