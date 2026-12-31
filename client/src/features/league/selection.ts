import { leagueScopeSchema, type LeagueScope } from "@shared/api/league-scope";
import type { Preferences } from "@shared/api/account";
import type { UserLeague } from "@shared/api/leagues";
import { dateSchema } from "@shared/api/daily-stats-values";
import {
  MATCHUP_DAYS,
  openingScreen,
  REPORT_VIEWS,
  type IsoDate,
  type MatchupDay,
  type ReportView,
  type Screen,
} from "./screens";
import { boardQuery, DEFAULT_BOARD, parseBoard, type LeagueBoardState } from "./league-board-state";

/** What the user is looking at: a league, a team in it, a screen, and that screen's scope or day. */
export interface Selection {
  readonly leagueKey: string;
  readonly teamKey: string;
  readonly screen: Screen;
  /** The League screen's period, or the week Matchup Week shows; other screens use the current week. */
  readonly scope: LeagueScope;
  /** The Matchup day; other screens keep today. */
  readonly day: MatchupDay;
  /** The team Matchup compares with when the user picked one, else null for Yahoo's opponent. */
  readonly opponent: string | null;
  /** League's view, sort and picked category; other screens keep the default. */
  readonly board: LeagueBoardState;
  /** The part of the daily report shown; other screens keep "week". */
  readonly report: ReportView;
}

/** What a URL says, before it is checked against the user's leagues and wired screens. */
export type RequestedSelection = Selection;

const PATH = /^\/leagues\/([^/]+)\/teams\/([^/]+)\/(.+?)\/?$/;

/**
 * The URL that holds a selection, so refresh, back and shared links all work:
 * `…/matchup/<day>` (`…/matchup/week/<n>` for a past week, `…/matchup/day/<date>`
 * for a past date, `?vs=<team>` for a picked opponent), `…/players`,
 * `…/report` (`…/report/players`, `…/report/opponent`), or
 * `…/<scope>` for League, as before daily stats, with League's view, sort and
 * category in the query string when they differ from the default.
 */
export function selectionPath({
  leagueKey,
  teamKey,
  screen,
  scope,
  day,
  opponent,
  board,
  report,
}: Selection): string {
  const base = `/leagues/${encodeURIComponent(leagueKey)}/teams/${encodeURIComponent(teamKey)}`;
  if (screen === "matchup") {
    const vs = opponent === null ? "" : `?vs=${encodeURIComponent(opponent)}`;
    return `${base}/matchup/${matchupPart(day, scope)}${vs}`;
  }
  if (screen === "report") {
    return report === "week" ? `${base}/report` : `${base}/report/${report}`;
  }
  return screen === "players" ? `${base}/players` : `${base}/${scope}${boardQuery(board)}`;
}

/** Matchup's part of the path: the day's word, `week/<n>` for a past week or `day/<date>`. */
function matchupPart(day: MatchupDay, scope: LeagueScope): string {
  if (day === "week") {
    return typeof scope === "number" ? `week/${scope}` : "week";
  }
  return isIsoDate(day) ? `day/${day}` : day;
}

/** Whether a string is a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: string): value is IsoDate {
  if (!dateSchema.safeParse(value).success) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

type ScreenPart = Pick<Selection, "screen" | "scope" | "day" | "opponent" | "board" | "report">;

/** What every screen but the one a path names keeps: today, no picked opponent, and each view's default. */
const DEFAULTS = {
  scope: "current",
  day: "today",
  opponent: null,
  board: DEFAULT_BOARD,
  report: "week",
} as const satisfies Omit<ScreenPart, "screen">;

/** `<day>`, `week/<n>` for one scoring week, or `day/<date>` for one date; `?vs=` names a picked opponent. */
function parseMatchup(
  day: string | undefined,
  detail: string | undefined,
  search: string
): ScreenPart | null {
  const opponent = new URLSearchParams(search).get("vs") || null;
  const matchup = (found: MatchupDay, scope: LeagueScope): ScreenPart => ({
    ...DEFAULTS,
    screen: "matchup",
    scope,
    day: found,
    opponent,
  });
  if (day === "day") {
    return detail !== undefined && isIsoDate(detail) ? matchup(detail, "current") : null;
  }
  return parseNamedDay(day, detail, matchup);
}

/** `today`, `yesterday`, `week` or `week/<n>`. */
function parseNamedDay(
  day: string | undefined,
  detail: string | undefined,
  matchup: (found: MatchupDay, scope: LeagueScope) => ScreenPart
): ScreenPart | null {
  const found = MATCHUP_DAYS.find((candidate) => candidate === day);
  if (!found || (detail !== undefined && found !== "week")) {
    return null;
  }
  const scope = detail === undefined ? "current" : leagueScopeSchema.safeParse(detail).data;
  return typeof scope === "number" || scope === "current" ? matchup(found, scope) : null;
}

/** `…/report`, or `…/report/<view>` for a view other than the week. */
function parseReport(view: string | undefined, extra: string | undefined): ScreenPart | null {
  const found = view === undefined ? "week" : REPORT_VIEWS.find((name) => name === view);
  return found === undefined || extra !== undefined
    ? null
    : { ...DEFAULTS, screen: "report", report: found };
}

/** The screen, scope and day that the rest of the path names, or null; League's board comes from the query. */
function parseScreen(rest: string, search: string): ScreenPart | null {
  const [first, second, third, ...extra] = rest.split("/");
  if (first === "matchup") {
    return extra.length > 0 ? null : parseMatchup(second, third, search);
  }
  if (first === "report") {
    return parseReport(second, third);
  }
  if (second !== undefined || third !== undefined) {
    return null;
  }
  if (first === "players") {
    return { ...DEFAULTS, screen: "players" };
  }
  const scope = leagueScopeSchema.safeParse(first);
  return scope.success
    ? { ...DEFAULTS, screen: "league", scope: scope.data, board: parseBoard(search) }
    : null;
}

/** The selection a path (with its query string, if any) asks for, or null when it isn't a league path. */
export function parseSelectionPath(path: string): RequestedSelection | null {
  const [pathname, search = ""] = path.split("?");
  const match = PATH.exec(pathname);
  if (!match) {
    return null;
  }
  try {
    const screen = parseScreen(decodeURIComponent(match[3]), search);
    return screen
      ? {
          leagueKey: decodeURIComponent(match[1]),
          teamKey: decodeURIComponent(match[2]),
          ...screen,
        }
      : null;
  } catch {
    return null;
  }
}

/**
 * A league in progress first, then one that hasn't started, then the newest
 * finished one (the list arrives newest season first).
 */
export function pickDefaultLeague(leagues: readonly UserLeague[]): UserLeague | undefined {
  return (
    leagues.find((league) => league.status === "active") ??
    leagues.find((league) => league.status === "preseason") ??
    leagues[0]
  );
}

function teamIn(league: UserLeague, teamKey: string | null): string {
  return teamKey !== null && teamKey.startsWith(`${league.leagueKey}.t.`)
    ? teamKey
    : league.teamKey;
}

/** The period a screen opens on: League opens on the season totals, the others on the current week. */
function openingScope(screen: Screen): LeagueScope {
  return screen === "league" ? "season" : "current";
}

/** Where a visit to a league starts: the opening screen and its period, today. */
function opening(screens: readonly Screen[]): ScreenPart {
  const screen = openingScreen(screens);
  return { ...DEFAULTS, screen, scope: openingScope(screen) };
}

/** The selection after opening another screen from the tab bar; League starts on the season standings, Report on this week. */
export function openScreen(selection: Selection, screen: Screen): Selection {
  if (screen === "league") {
    return { ...selection, screen, scope: openingScope(screen), board: DEFAULT_BOARD };
  }
  return screen === "report"
    ? { ...selection, screen, report: DEFAULTS.report }
    : { ...selection, screen };
}

/**
 * The selection to show. The URL wins when it names one of the user's leagues
 * and a wired screen; otherwise a new visit starts from the saved choice, then
 * from the default league, on the opening screen. The team is the URL's when it
 * belongs to the league, else the user's.
 */
export function resolveSelection(
  requested: RequestedSelection | null,
  leagues: readonly UserLeague[],
  preferences: Preferences,
  screens: readonly Screen[]
): Selection | null {
  const fromUrl = leagues.find((league) => league.leagueKey === requested?.leagueKey);
  if (fromUrl && requested) {
    const { leagueKey: _league, teamKey, ...part } = requested;
    return {
      leagueKey: fromUrl.leagueKey,
      teamKey: teamIn(fromUrl, teamKey),
      ...(screens.includes(part.screen) ? part : opening(screens)),
    };
  }
  const saved = leagues.find((league) => league.leagueKey === preferences.selectedLeagueKey);
  const league = saved ?? pickDefaultLeague(leagues);
  if (!league) {
    return null;
  }
  const preferredTeam = saved ? preferences.selectedTeamKey : null;
  return {
    leagueKey: league.leagueKey,
    teamKey: teamIn(league, preferredTeam),
    ...opening(screens),
  };
}

/**
 * The selection after the user changes part of it. Choosing another league
 * moves to the user's own team there and resets League's board and Matchup's
 * opponent, which may not exist there; otherwise the team stays unless changed.
 */
export function applyChange(
  current: Selection,
  change: Partial<Selection>,
  leagues: readonly UserLeague[]
): Selection {
  const leagueKey = change.leagueKey ?? current.leagueKey;
  const league = leagues.find((item) => item.leagueKey === leagueKey);
  const leagueChanged = leagueKey !== current.leagueKey;
  return {
    ...current,
    ...change,
    leagueKey,
    board: leagueChanged ? DEFAULT_BOARD : (change.board ?? current.board),
    // Another league's teams are all different, so a picked opponent can't carry over.
    opponent: leagueChanged
      ? null
      : change.opponent === undefined
        ? current.opponent
        : change.opponent,
    teamKey: leagueChanged
      ? (league?.teamKey ?? current.teamKey)
      : (change.teamKey ?? current.teamKey),
  };
}
