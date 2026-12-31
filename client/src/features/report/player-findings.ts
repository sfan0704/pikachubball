/**
 * What the report says about one player: a sentence for each finding, and the
 * list of everything checked. The rules themselves are in shared/domain; this
 * only puts their answers and numbers into words.
 */
import type { ReportedPlayer } from "@shared/api/daily-report";
import {
  REPORT_CUTOFFS,
  SCORING_STAT_IDS,
  statNight,
  type LeagueCategory,
  type StandoutStat,
  type StatNight,
} from "@shared/domain";
import { averageValueText, cardValueText, categoryLabel } from "@/features/league/categories";
import { countText, isUnchecked, listText, minutesText, usualMinutesText } from "./report-text";

type Findings = ReportedPlayer["findings"];

/** What was different about the game. A role change is a fact here, not the reason for the minutes: it can come with normal ones. */
function gameTags({ blowout, foulTrouble, roleChange }: Findings): string[] {
  return [
    roleChange.result === "yes"
      ? roleChange.numbers.started
        ? "Now starting"
        : "Now off the bench"
      : null,
    blowout.result === "yes" ? "Blowout" : null,
    foulTrouble.result === "yes" ? countText(foulTrouble.numbers.fouls ?? 0, "foul") : null,
  ].filter((tag) => tag !== null);
}

/** Whether the minutes were far from normal and no check explains them. */
function isUnexplained({ line, findings }: ReportedPlayer): boolean {
  const minutes = line.minutes.value;
  const normal = findings.blowout.numbers.normalMinutes;
  return (
    minutes !== null &&
    normal !== null &&
    findings.cause.result !== "verified" &&
    Math.abs(minutes - normal) >= REPORT_CUTOFFS.shortMinutes
  );
}

/** One thing that stands out about a player, with the numbers behind it. */
export interface Fact {
  /** What it is: "Blowout", or the stat itself, "31 PTS". */
  readonly label: string;
  readonly detail: string;
  /** Whether a stat was good or bad for the player; null for everything else. */
  readonly tone: StandoutStat["tone"] | null;
}

/** The most stats one line shows, so a wild night stays short. */
const MOST_STATS = 2;

/** "31 PTS", "3/20 FG". */
function gameStatText({ category, game }: StandoutStat): string {
  const label = categoryLabel(category);
  return game.numerator === undefined || game.denominator === undefined
    ? `${cardValueText(category, game.value)} ${label}`
    : `${game.numerator}/${game.denominator} ${label.replace("%", "")}`;
}

/** The game's stats against the player's season. */
export function playerStatNight(
  player: ReportedPlayer,
  categories: readonly LeagueCategory[]
): StatNight {
  return statNight(categories, player.line.stats, player.form.season.averages);
}

function statFacts(player: ReportedPlayer, categories: readonly LeagueCategory[]): Fact[] {
  return playerStatNight(player, categories)
    .standouts.slice(0, MOST_STATS)
    .map((stat) => ({
      label: gameStatText(stat),
      detail: `normally ${averageValueText(stat.category, stat.average)}`,
      tone: stat.tone,
    }));
}

/** The labels about playing time, on one line with the minutes they are about. */
function minutesFact(player: ReportedPlayer): Fact | null {
  const { minutesTrend, blowout } = player.findings;
  const { direction } = minutesTrend.numbers;
  const trend = minutesTrend.result === "yes" && direction !== null ? [`Minutes ${direction}`] : [];
  const found = [...gameTags(player.findings), ...trend];
  const labels = found.length === 0 && isUnexplained(player) ? ["No cause found"] : found;
  if (labels.length === 0) {
    return null;
  }
  const normal = blowout.numbers.normalMinutes;
  const usual = normal === null ? "" : `, normally ${usualMinutesText(normal)}`;
  return {
    label: labels.join(" · "),
    detail: `${minutesText(player.line.minutes.value)} min${usual}`,
    tone: null,
  };
}

function shootingFact(
  { findings: { sellHigh } }: ReportedPlayer,
  categories: readonly LeagueCategory[]
): Fact | null {
  // A gain in steals or blocks says nothing about shooting.
  const up = categories.filter(
    ({ statId }) => SCORING_STAT_IDS.has(statId) && sellHigh.numbers.wellAbove.includes(statId)
  );
  return sellHigh.result === "yes"
    ? {
        label: "Hot shooting",
        detail: `${listText(up.map(categoryLabel))} up over 14 days`,
        tone: null,
      }
    : null;
}

/** What stands out about a player: the game's stats, then playing time, then form. Empty when nothing does. */
export function playerFacts(player: ReportedPlayer, categories: readonly LeagueCategory[]): Fact[] {
  return [
    ...statFacts(player, categories),
    minutesFact(player),
    shootingFact(player, categories),
  ].filter((fact) => fact !== null);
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

function sellHighDetail(check: Findings["sellHigh"]): string {
  const { numbers } = check;
  if (isUnchecked(check)) {
    return numbers.last14Games < REPORT_CUTOFFS.recentMinGames
      ? `Needs ${REPORT_CUTOFFS.recentMinGames} games in 14 days`
      : "Some of the numbers are missing";
  }
  const { wellAbove, wellBelow } = numbers;
  return `${countText(wellAbove.length, "category", "categories")} up, ${wellBelow.length} down in 14 days`;
}

function statNightLine(player: ReportedPlayer, categories: readonly LeagueCategory[]): CheckLine {
  const label = "Stat night";
  const { standouts, complete } = playerStatNight(player, categories);
  if (standouts.length > 0) {
    return { label, result: "yes", detail: standouts.map(gameStatText).join(", ") };
  }
  return complete
    ? { label, result: "no", detail: "No stat far from the season average" }
    : { label, result: "not-checked", detail: "Some of the numbers are missing" };
}

/** Everything the report checks about a player, each with its answer and the numbers behind it. */
export function checkLines(
  player: ReportedPlayer,
  categories: readonly LeagueCategory[]
): CheckLine[] {
  const { blowout, foulTrouble, roleChange, minutesTrend, sellHigh } = player.findings;
  return [
    statNightLine(player, categories),
    { label: "Blowout", result: blowout.result, detail: blowoutDetail(blowout) },
    { label: "Foul trouble", result: foulTrouble.result, detail: foulDetail(foulTrouble) },
    { label: "Role change", result: roleChange.result, detail: roleDetail(roleChange) },
    { label: "Minutes trend", result: minutesTrend.result, detail: trendDetail(minutesTrend) },
    { label: "Hot shooting", result: sellHigh.result, detail: sellHighDetail(sellHigh) },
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
