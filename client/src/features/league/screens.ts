import type { Features } from "@shared/api/account";

/** The daily-stats screens; League holds the rankings and the views built on them. */
export type Screen = "matchup" | "players" | "league" | "report";

/** The daily report's views, one section of the report each, as the URL names them. */
export const REPORT_VIEWS = ["week", "players", "opponent"] as const;

/** Which part of the daily report shows. */
export type ReportView = (typeof REPORT_VIEWS)[number];

/** The Matchup periods named by a word; any other day is named by its date. */
export const MATCHUP_DAYS = ["today", "yesterday", "week"] as const;

/** A US Eastern calendar date, for example "2026-11-05". */
export type IsoDate = `${number}-${number}-${number}`;

/** Which day Matchup shows: today, yesterday, the week, or one past date. */
export type MatchupDay = (typeof MATCHUP_DAYS)[number] | IsoDate;

/**
 * The screens this server has wired, in navigation order. League is always
 * there; Report reads what both Matchup and Players do, so it needs both.
 */
export function availableScreens(features: Features): readonly Screen[] {
  return [
    ...(features.matchupAndLeague ? (["matchup"] as const) : []),
    ...(features.players ? (["players"] as const) : []),
    "league",
    ...(features.matchupAndLeague && features.players ? (["report"] as const) : []),
  ];
}

/** Where a new visit opens: Matchup when it is wired, else League. */
export function openingScreen(screens: readonly Screen[]): Screen {
  return screens.includes("matchup") ? "matchup" : "league";
}

/** The screen names as the navigation shows them. */
export const SCREEN_LABELS: Readonly<Record<Screen, string>> = {
  matchup: "Matchup",
  players: "Players",
  league: "League",
  report: "Report",
};
