/**
 * The report's "this week's actions" section (FAN-222): where the matchup
 * stands and what can still change, the adds and lineup slots left, and the
 * numbers of the user's own players and of everyone available. It gives facts
 * and no add or drop advice, which is a judgement for the reader (FAN-242).
 */
import {
  capOf,
  categoryInPlayCheck,
  countedTotals,
  teamPerGame,
  type CategoryInPlayNumbers,
  type Check,
  type LeagueCategory,
  type TeamPace,
  type TeamRow,
  type TeamTable,
} from "../../../shared/domain";
import { headToHead, teamsIn } from "../matchup-summary";
import { findingFact, workedOutFact, yahooFact, type ReportSection } from "../report-section";
import { knownSetting } from "../tool-values";
import { datesLeft, openDays, rosterToday } from "./report-actions-lineup";
import { pickupsOut, scalesOf } from "./report-actions-pickups";
import { addsOf, readActions, type ActionsRead, type PlayerPeriods } from "./report-actions-reads";
import { rosterOut } from "./report-actions-roster";
import { outlookOut } from "./report-outlook";
import { playerDays } from "./team-day-players";

/** One team's counted totals this week, and the pace of the starters it has now. */
function paceOf(
  read: ActionsRead,
  teamIndex: number,
  row: TeamRow,
  categories: readonly LeagueCategory[]
): TeamPace {
  const starters = rosterToday(read, teamIndex).flatMap(({ player, isStartingSlot }) => {
    const season = read.rostered.season.get(player.playerKey);
    const gamesLeft = datesLeft(read, player.nbaTeam)?.length ?? 0;
    return isStartingSlot && season !== undefined ? [{ season, gamesLeft }] : [];
  });
  return {
    counted: countedTotals(playerDays(read.week.ranges[teamIndex].days), categories),
    perGame: teamPerGame(starters, categories),
    gamesLeft: row.games?.remaining ?? null,
  };
}

/** Both teams at their pace; null without an opponent. */
function pacesOf(
  read: ActionsRead,
  { mine, theirs }: { mine?: TeamRow; theirs?: TeamRow },
  categories: readonly LeagueCategory[]
): { readonly me: TeamPace; readonly them: TeamPace } | null {
  return mine === undefined || theirs === undefined
    ? null
    : { me: paceOf(read, 0, mine, categories), them: paceOf(read, 1, theirs, categories) };
}

/** Each category's in-play check; null without an opponent. */
function inPlayChecks(
  paces: ReturnType<typeof pacesOf>,
  categories: readonly LeagueCategory[]
): ReadonlyMap<string, Check<CategoryInPlayNumbers>> | null {
  return paces === null
    ? null
    : new Map(
        categories.map((category) => [
          category.statId,
          categoryInPlayCheck(category, paces.me, paces.them),
        ])
      );
}

/** The matchup's score and what can still change in it; no opponent means no checks and no adds of theirs. */
function matchupOut(
  read: ActionsRead,
  table: TeamTable,
  teams: ReturnType<typeof teamsIn>,
  inPlay: ReturnType<typeof inPlayChecks>
) {
  const live = (row: TeamRow | undefined) => row?.games?.live ?? null;
  return {
    score: yahooFact(`${teams.named.teamKey}.score`, {
      ...headToHead(table, teams),
      gamesLive: { mine: live(teams.mine), theirs: live(teams.theirs) },
    }),
    categoriesInPlay:
      inPlay === null
        ? null
        : Object.fromEntries(
            [...inPlay].map(([statId, check]) => [
              statId,
              // It is a pace from averages, not a projection.
              findingFact(`${statId}.inPlay`, check, "estimate"),
            ])
          ),
    addsLeft: {
      mine: addsOut(read, teams.named.teamKey),
      theirs: teams.theirs ? addsOut(read, teams.theirs.teamKey) : null,
    },
  };
}

/** A team's adds left, this scoring week and this season. */
function addsOut(read: ActionsRead, teamKey: string) {
  const adds = addsOf(read, teamKey);
  return yahooFact(`${teamKey}.addsLeft`, {
    thisWeek: knownSetting(adds?.thisWeek ?? null),
    thisSeason: knownSetting(adds?.thisSeason ?? null),
  });
}

/** What was read of the pool, said plainly when it isn't all of it. */
function poolOut(leagueKey: string, { available, rostered }: ActionsRead) {
  const { players, complete } = available.pool;
  const freeAgents = players.filter(({ ownership }) => ownership.kind === "freeAgent").length;
  return yahooFact(`${leagueKey}.pool`, {
    playersRead: players.length,
    freeAgents,
    onWaivers: players.length - freeAgents,
    complete,
    ...(complete
      ? {}
      : { warning: "The pool wasn't read to its end: better players may be missing here" }),
    rosteredPlayersCompared: rostered.season.size,
    ...(rostered.complete
      ? {}
      : { rosteredWarning: "Not every rostered player was read to measure these scores" }),
  });
}

/** The Yahoo data the section's facts come from, for the report's fingerprint; lists that Yahoo reorders go by player. */
function dataOf(read: ActionsRead, { mine, theirs }: ReturnType<typeof teamsIn>) {
  const { available, rostered, rules, week } = read;
  const periods = ({ season, last14 }: PlayerPeriods) => [
    Object.fromEntries(season),
    Object.fromEntries(last14),
  ];
  return {
    today: read.today,
    teams: [mine, theirs],
    rosterSlots: rules.rosterSlots,
    addsCountSameDay: rules.addsCountSameDay,
    caps: [capOf(rules.weeklyAddLimit), capOf(rules.seasonAddLimit)],
    moves: rules.teams.filter(({ teamKey }) => [mine?.teamKey, theirs?.teamKey].includes(teamKey)),
    days: week.ranges.map(({ days }) => days),
    schedules: Object.fromEntries(read.schedules),
    begun: [...read.begun].sort(),
    pool: Object.fromEntries(available.pool.players.map((row) => [row.player.playerKey, row])),
    complete: [available.pool.complete, rostered.complete],
    totals: [periods(available.periods), periods(rostered)],
    rosteredPercents: Object.fromEntries(read.rosteredPercents),
  };
}

/** `actions`: the user's matchup, adds and open slots, the user's players and the available ones. */
export const actionsSection: ReportSection = async (request, context) => {
  const { leagueKey, teamKey, punts, table, reportDate } = request;
  const categories = table.settings.categories;
  const teams = teamsIn(table, table, teamKey);
  const teamKeys = teams.theirs ? [teamKey, teams.theirs.teamKey] : [teamKey];
  const read = await readActions(context, { leagueKey, reportDate }, teamKeys);
  const roster = rosterToday(read, 0);
  const days = openDays(read, roster);
  const inPlay = inPlayChecks(pacesOf(read, teams, categories), categories);
  // Not checked doesn't mean decided, so only a measured "no" takes a category out.
  const categoriesInPlay = new Set(
    categories.map(({ statId }) => statId).filter((statId) => inPlay?.get(statId)?.result !== "no")
  );
  const scales = scalesOf(read, categories);
  const inputs = { read, categories, punts, categoriesInPlay, days, scales };
  const pickups = pickupsOut(inputs);
  return {
    fetchedAt: read.fetchedAt,
    data: dataOf(read, teams),
    body: {
      today: read.today,
      ...matchupOut(read, table, teams, inPlay),
      openLineupSlots: workedOutFact(
        `${teamKey}.openSlots`,
        days === null ? "not-checked" : "verified",
        { weekEnds: read.week.week.end, days }
      ),
      pool: poolOut(leagueKey, read),
      ...rosterOut(inputs, { teamKey, leagueKey, roster }),
      ...pickups.body,
      ...(request.forScreen ? outlookOut(read, teams, categories, pickups.playerKeys) : {}),
    },
  };
};
