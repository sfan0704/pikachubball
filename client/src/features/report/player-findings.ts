/**
 * What the report says about one player: a sentence for each finding, and the
 * list of everything checked. The rules themselves are in shared/domain; this
 * only puts their answers and numbers into words.
 */
import type { NotPlayedPlayer, ReportedPlayer } from "@shared/api/daily-report";
import { REPORT_CUTOFFS } from "@shared/domain";
import {
  countText,
  isUnchecked,
  listText,
  minutesText,
  usualMinutesText,
  type Note,
} from "./report-text";

type Findings = ReportedPlayer["findings"];

/** "Minutes up.": the last close games against those before; null without a trend. */
export function trendNote({ minutesTrend }: Findings): Note | null {
  const { direction, recentMinutes, earlierMedian } = minutesTrend.numbers;
  return minutesTrend.result !== "yes" || direction === null
    ? null
    : {
        tag: `Minutes ${direction}`,
        text: `${listText(recentMinutes.map(minutesText))} in the last three close games, ${usualMinutesText(earlierMedian)} before that.`,
      };
}

/** "Sell-high signal."; null without one. */
export function sellHighNote({ sellHigh }: Findings): Note | null {
  const up = sellHigh.numbers.wellAbove.length;
  return sellHigh.result !== "yes"
    ? null
    : {
        tag: "Sell-high signal",
        text: `${countText(up, "category", "categories")} up over 14 days on better shooting, with the same minutes.`,
      };
}

/** What the checks found behind a change in minutes. */
function causeNotes({ blowout, foulTrouble, roleChange }: Findings): Note[] {
  const notes: Note[] = [];
  if (roleChange.result === "yes") {
    notes.push({
      tag: "Role change",
      text: roleChange.numbers.started
        ? "Started, after coming off the bench the game before."
        : "Came off the bench, after starting the game before.",
    });
  }
  if (blowout.result === "yes") {
    notes.push({
      tag: "Blowout",
      text: `Fewer minutes in a ${blowout.numbers.margin}-point game.`,
    });
  }
  if (foulTrouble.result === "yes") {
    notes.push({
      tag: "Foul trouble",
      text: `Fewer minutes with ${countText(foulTrouble.numbers.fouls ?? 0, "foul")}.`,
    });
  }
  return notes;
}

/** "No cause found.": minutes far from normal that no check explains; null otherwise. */
function unexplainedNote({ line, findings }: ReportedPlayer): Note | null {
  const minutes = line.minutes.value;
  const normal = findings.blowout.numbers.normalMinutes;
  if (minutes === null || normal === null || findings.cause.result === "verified") {
    return null;
  }
  return Math.abs(minutes - normal) < REPORT_CUTOFFS.shortMinutes
    ? null
    : {
        tag: "No cause found",
        text: `${minutes > normal ? "More" : "Fewer"} minutes than normal.`,
      };
}

/** One sentence for each finding about the player's game and form; none when nothing stands out. */
export function playerNotes(player: ReportedPlayer): Note[] {
  const trend = trendNote(player.findings);
  const causes = [...(trend ? [trend] : []), ...causeNotes(player.findings)];
  const unexplained = causes.length === 0 ? unexplainedNote(player) : null;
  const sellHigh = sellHighNote(player.findings);
  return [...causes, ...(unexplained ? [unexplained] : []), ...(sellHigh ? [sellHigh] : [])];
}

/** The players with a finding first, each group in roster order. */
export function byFinding(players: readonly ReportedPlayer[]) {
  const noted = players.map((player) => ({ player, notes: playerNotes(player) }));
  return [
    ...noted.filter(({ notes }) => notes.length > 0),
    ...noted.filter(({ notes }) => notes.length === 0),
  ];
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

/** Everything the report checks about a player, each with its answer and the numbers behind it. */
export function checkLines({ findings }: ReportedPlayer): CheckLine[] {
  const { blowout, foulTrouble, roleChange, minutesTrend, sellHigh } = findings;
  return [
    { label: "Blowout", result: blowout.result, detail: blowoutDetail(blowout) },
    { label: "Foul trouble", result: foulTrouble.result, detail: foulDetail(foulTrouble) },
    { label: "Role change", result: roleChange.result, detail: roleDetail(roleChange) },
    { label: "Minutes trend", result: minutesTrend.result, detail: trendDetail(minutesTrend) },
    { label: "Sell high", result: sellHigh.result, detail: sellHighDetail(sellHigh) },
    { label: "Teammates", result: "not-checked", detail: "Who was out or back isn't read" },
  ];
}

const NOT_PLAYED: Readonly<Record<NotPlayedPlayer["reason"], string>> = {
  "no-game": "No game",
  "did-not-play": "Did not play",
  "not-yet-played": "Not played yet",
  unavailable: "Not known",
};

/** Why a player didn't play: today's injury tag with its reason, else what Yahoo says about the day. */
export function notPlayedText({ injury, reason }: NotPlayedPlayer): string {
  return injury.tag === null
    ? NOT_PLAYED[reason]
    : [injury.tag.designation, injury.tag.reason].filter((part) => part !== null).join(" · ");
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
