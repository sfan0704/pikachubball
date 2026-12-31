/** What the report says about the day it covers, and why there is no report. */
import type { NoReportStatus, PlayersReport, ReadyReport } from "@shared/api/daily-report";
import type { Note } from "./report-text";

/** "Dec 29": a US Eastern date, without the weekday. */
export function monthDayText(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Lines above the players when the day isn't yesterday, or didn't count in this week's matchup. */
export function dayNotes({
  yesterday,
  inCurrentWeek,
}: Pick<ReadyReport<PlayersReport>, "yesterday" | "inCurrentWeek">): Note[] {
  const notes: Note[] = [];
  if (yesterday === "no-games") {
    notes.push({
      tag: "No NBA games yesterday",
      text: "This is the last day with finished games.",
    });
  }
  if (yesterday === "not-finished") {
    notes.push({
      tag: "Yesterday isn't final yet",
      text: "This is the last day whose games are all finished.",
    });
  }
  if (inCurrentWeek === false) {
    notes.push({
      tag: "Last week's matchup",
      text: "These games counted there, not in this week's.",
    });
  }
  return notes;
}

/** The message in place of the report, by why there is none. */
export const NO_REPORT: Readonly<Record<NoReportStatus, { title: string; text: string }>> = {
  "season-not-started": {
    title: "The season hasn't started",
    text: "Your first report comes after the league's first day of games.",
  },
  "season-finished": {
    title: "The season is over",
    text: "There are no more games to report in this league.",
  },
  "no-finished-games": {
    title: "No finished games",
    text: "Yahoo shows no finished NBA games in the last two weeks.",
  },
};
