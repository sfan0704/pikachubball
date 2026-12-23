import {
  luckSteps,
  resultsPlayed,
  winPercentage,
  winPercentageRanks,
  type AllPlayTable,
  type CountedPeriod,
  type LuckSteps,
  type SkippedWeek,
  type TeamRecord,
  type TeamTable,
} from "@shared/domain";
import { categoryLabel, UNAVAILABLE } from "@/features/league/categories";
import { teamCells } from "./league-board-model";
import {
  luckText,
  officialRecords,
  ordinal,
  recordText,
  skippedThisWeek,
} from "./league-standings-model";

/** One box of the team sheet's strip: Standing, All-play, Per game, Luck, or This week when it was skipped. */
export interface SummaryItem {
  readonly label: "Standing" | "All-play" | "Per game" | "Luck" | "This week";
  /** The place as an ordinal, or the signed luck; a dash when unknown. */
  readonly value: string;
  /** The record behind the place, or what luck is counted in. */
  readonly detail: string;
}

/** One of the two numbers luck compares: what it is, how it is counted, and the number. */
export interface LuckLine {
  readonly label: "Real wins" | "Expected wins";
  readonly how: string;
  readonly value: string;
}

/** A team's luck in plain words: the answer, the two numbers behind it, and any weeks left out. */
export interface LuckStory {
  /** "2.7 fewer wins than expected". */
  readonly headline: string;
  readonly lines: readonly LuckLine[];
  /** "Week 8 was skipped, so it isn't counted here."; null when every week counted. */
  readonly note: string | null;
}

/** One category of a team's all-play: the category and its W–L–T against every team. */
export interface AllPlayCell {
  readonly statId: string;
  readonly label: string;
  readonly record: string;
}

/** One term in the ⓘ: a plain sentence, then the viewer's own numbers when they are known. */
export interface ExplanationItem {
  readonly term: "W–L–T" | "All-play" | "Per game" | "Luck" | "Skipped week" | "Categories";
  readonly text: string;
  readonly yours: string | null;
}

/** One decimal, as the luck maths shows each step ("14.5"). */
function oneDecimal(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1);
}

/** A win % with one decimal ("54.3%"). */
function percentText(share: number): string {
  return `${(Math.round(share * 1000) / 10).toFixed(1)}%`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function placeText(place: number | null | undefined): string {
  return place === null || place === undefined ? UNAVAILABLE : ordinal(place);
}

/** The places by all-play win %, keyed by team key. */
function allPlayPlaces(allPlay: AllPlayTable): Readonly<Record<string, number | null>> {
  return winPercentageRanks(
    Object.fromEntries(Object.entries(allPlay).map(([teamKey, record]) => [teamKey, record.total]))
  );
}

/** A team's luck from its counted record and all-play; null when either is unknown. */
function teamLuck(period: CountedPeriod | null, teamKey: string): LuckSteps | null {
  const official = period?.countedRecords[teamKey];
  const strength = period?.allPlay[teamKey];
  return official === undefined || strength === undefined
    ? null
    : luckSteps(official, strength.total);
}

/** What the luck maths shows for a team: its counted record, the steps and its all-play %. */
interface LuckParts {
  readonly official: TeamRecord;
  readonly steps: LuckSteps;
  readonly share: number;
}

function luckParts(period: CountedPeriod | null, teamKey: string): LuckParts | null {
  const official = period?.countedRecords[teamKey];
  const strength = period?.allPlay[teamKey];
  const steps = teamLuck(period, teamKey);
  const share = strength === undefined ? null : winPercentage(strength.total);
  return official === undefined || steps === null || share === null
    ? null
    : { official, steps, share };
}

function skippedWeeksOf(period: CountedPeriod | null, teamKey: string): readonly SkippedWeek[] {
  return period?.skippedWeeks[teamKey] ?? [];
}

/** "12 games, median 35", or "games unknown" when Yahoo didn't say. */
function gamesText(skipped: SkippedWeek): string {
  return skipped.played === null || skipped.median === null
    ? "games unknown"
    : `${skipped.played} games, median ${skipped.median}`;
}

/** "week 2" or "week 2, week 5". */
function weeksText(skipped: readonly SkippedWeek[]): string {
  return skipped.map((week) => `week ${week.week}`).join(", ");
}

/** An all-play box: the place and the record behind it, or dashes while all-play loads. */
function placeItem(
  label: "All-play" | "Per game",
  allPlay: AllPlayTable | null,
  teamKey: string
): SummaryItem {
  return {
    label,
    value: allPlay === null ? UNAVAILABLE : placeText(allPlayPlaces(allPlay)[teamKey]),
    detail: recordText(allPlay?.[teamKey]?.total),
  };
}

/**
 * The strip at the top of a team sheet: its official place and record, its
 * all-play and per-game places and records, and its luck. A week the team was skipped in
 * shows Standing and This week instead. Pass a null period while all-play
 * loads; those boxes then read as a dash.
 */
export function teamSummary(
  table: TeamTable,
  period: CountedPeriod | null,
  teamKey: string
): SummaryItem[] {
  const official = officialRecords(table);
  const standing: SummaryItem = {
    label: "Standing",
    value: placeText(winPercentageRanks(official)[teamKey]),
    detail: recordText(official[teamKey]),
  };
  const [skipped] = skippedWeeksOf(period, teamKey);
  if (skipped && skippedThisWeek(table, period, teamKey)) {
    return [standing, { label: "This week", value: "Skipped", detail: gamesText(skipped) }];
  }
  const luck = teamLuck(period, teamKey);
  return [
    standing,
    placeItem("All-play", period?.allPlay ?? null, teamKey),
    placeItem("Per game", period?.perGameAllPlay ?? null, teamKey),
    {
      label: "Luck",
      value: luck === null ? UNAVAILABLE : luckText(luck.luck),
      detail: "category wins",
    },
  ];
}

/** Luck as a plain sentence, rounded as the Luck box shows it. */
function luckHeadline(luck: number): string {
  const size = oneDecimal(Math.abs(luck));
  if (size === "0.0") {
    return "As many wins as expected";
  }
  return `${size} ${luck > 0 ? "more" : "fewer"} wins than expected`;
}

/** The season's note on the weeks the team was skipped in; null when there are none. */
function skippedNote(table: TeamTable, period: CountedPeriod, teamKey: string): string | null {
  const weeks = skippedWeeksOf(period, teamKey).map((skipped) => String(skipped.week));
  if (table.scope.kind !== "season" || weeks.length === 0) {
    return null;
  }
  if (weeks.length === 1) {
    return `Week ${weeks[0]} was skipped, so it isn't counted here.`;
  }
  const list = `${weeks.slice(0, -1).join(", ")} and ${weeks[weeks.length - 1]}`;
  return `Weeks ${list} were skipped, so they aren't counted here.`;
}

function realWinsHow({ wins, ties }: TeamRecord): string {
  const won = plural(wins, "win", "wins");
  return ties === 0
    ? won
    : `${won} + ${plural(ties, "tie", "ties")} (${ties === 1 ? "half a win" : "half a win each"})`;
}

/**
 * A team's luck told with its own numbers: how far its wins are from what was
 * expected, then the real wins (a tie as half) and the expected wins (its win
 * rate against every team × categories played). Null when the team has no
 * counted record or no all-play results, as in a week it was skipped.
 */
export function luckStory(
  table: TeamTable,
  period: CountedPeriod | null,
  teamKey: string
): LuckStory | null {
  const parts = luckParts(period, teamKey);
  if (period === null || parts === null) {
    return null;
  }
  const { official, steps, share } = parts;
  const played = plural(resultsPlayed(official), "category", "categories");
  return {
    headline: luckHeadline(steps.luck),
    lines: [
      { label: "Real wins", how: realWinsHow(official), value: oneDecimal(steps.realWins) },
      {
        label: "Expected wins",
        how: `${percentText(share)} win rate against every team × ${played}`,
        value: oneDecimal(steps.expectedWins),
      },
    ],
    note: skippedNote(table, period, teamKey),
  };
}

/**
 * Whether the sheet lists all-play category by category: only for periods
 * longer than one week, since within a week it says what the ranks already say.
 */
export function showsCategoryAllPlay(table: TeamTable): boolean {
  return table.scope.kind === "season" && table.settings.currentWeek > table.settings.startWeek;
}

/** A team's all-play W–L–T in each of the league's categories, in the league's order. */
export function allPlayCells(
  table: TeamTable,
  period: CountedPeriod | null,
  teamKey: string
): AllPlayCell[] {
  const byCategory = period?.allPlay[teamKey]?.byCategory;
  return table.settings.categories.map((category) => ({
    statId: category.statId,
    label: categoryLabel(category),
    record: recordText(byCategory?.[category.statId]),
  }));
}

function recordLine(table: TeamTable, teamKey: string): string | null {
  const official = officialRecords(table);
  const record = official[teamKey];
  if (record === undefined) {
    return null;
  }
  const place = placeText(winPercentageRanks(official)[teamKey]);
  return `You: ${recordText(record)} from ${plural(resultsPlayed(record), "category", "categories")}. That puts you ${place}.`;
}

/** The team's all-play total, its win % and its place; null without a result. */
function allPlayStanding(allPlay: AllPlayTable | null, teamKey: string) {
  const total = allPlay?.[teamKey]?.total;
  const share = total === undefined ? null : winPercentage(total);
  if (allPlay === null || total === undefined || share === null) {
    return null;
  }
  return { total, share, place: placeText(allPlayPlaces(allPlay)[teamKey]) };
}

function allPlayLine(period: CountedPeriod | null, teamKey: string): string | null {
  const standing = allPlayStanding(period?.allPlay ?? null, teamKey);
  if (standing === null) {
    return null;
  }
  const { total, share, place } = standing;
  return `You: ${recordText(total)} from ${plural(resultsPlayed(total), "category", "categories")} (${percentText(share)}), ${place} in the league.`;
}

function perGameLine(period: CountedPeriod | null, teamKey: string): string | null {
  const standing = allPlayStanding(period?.perGameAllPlay ?? null, teamKey);
  return standing === null
    ? null
    : `You: ${recordText(standing.total)} (${percentText(standing.share)}), ${standing.place} in the league.`;
}

function luckLine(period: CountedPeriod | null, teamKey: string): string | null {
  const parts = luckParts(period, teamKey);
  if (parts === null) {
    return null;
  }
  const { official, steps, share } = parts;
  return `You: ${oneDecimal(steps.realWins)} real − ${oneDecimal(steps.expectedWins)} expected (${percentText(share)} × ${resultsPlayed(official)}) = ${luckText(steps.luck)}.`;
}

function skippedLine(
  table: TeamTable,
  period: CountedPeriod | null,
  teamKey: string
): string | null {
  if (period === null) {
    return null;
  }
  const skipped = skippedWeeksOf(period, teamKey);
  if (table.scope.kind === "week") {
    return skipped[0] ? `You: skipped (${gamesText(skipped[0])}).` : "You: counted.";
  }
  return skipped.length === 0 ? "You: every week counted." : `You: ${weeksText(skipped)} skipped.`;
}

function categoriesLine(table: TeamTable, teamKey: string): string | null {
  const best = teamCells(table, teamKey)
    .flatMap((cell) => (cell.rank === null ? [] : [{ label: cell.label, rank: cell.rank }]))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 2);
  if (best.length === 0) {
    return null;
  }
  return `Your best: ${best.map((cell) => `${cell.label} (${ordinal(cell.rank)})`).join(", ")}.`;
}

/**
 * The ⓘ: W–L–T, All-play, Per game, Luck, Skipped week and Categories, each a plain sentence and then
 * the viewer's own numbers for the period. A number not known yet (the table
 * or all-play loading, no record) leaves its line out rather than guessing.
 */
export function explanationItems(
  table: TeamTable | null,
  period: CountedPeriod | null,
  myTeamKey: string
): ExplanationItem[] {
  const categories =
    table === null
      ? "the league's categories"
      : `the ${plural(table.settings.categories.length, "category", "categories")}`;
  return [
    {
      term: "W–L–T",
      text: `Every week you play one team. Each of ${categories} is a win, loss or tie, and they add up over the period. This is the official Yahoo record, and Standings ranks by it.`,
      yours: table === null ? null : recordLine(table, myTeamKey),
    },
    {
      term: "All-play",
      text: "Your record if you played every team every week. Takes the opponent draw out.",
      yours: allPlayLine(period, myTeamKey),
    },
    {
      term: "Per game",
      text: "All-play with counting stats per game played. Takes the NBA schedule and streaming out.",
      yours: perGameLine(period, myTeamKey),
    },
    {
      term: "Luck",
      text: "Your real category wins minus the wins your all-play rate would give you over the same categories. A tie counts as half a win. Plus means the schedule helped you; minus means it hurt.",
      yours: table === null ? null : luckLine(period, myTeamKey),
    },
    {
      term: "Skipped week",
      text: "Under 70% of the league's median games in a finished week: no all-play, per game, luck or category ranks that week.",
      yours: table === null ? null : skippedLine(table, period, myTeamKey),
    },
    {
      term: "Categories",
      text: "Each team ranked in each category from the period's totals. 1 is best; the top three are green and the bottom three red.",
      yours: table === null ? null : categoriesLine(table, myTeamKey),
    },
  ];
}
