/**
 * The report's "this week's actions" section (FAN-222): where the matchup
 * stands and what can still change, the adds and lineup slots left, and the
 * numbers of the user's own players and of everyone available. It gives facts
 * and no add or drop advice, which is a judgement for the reader (FAN-242).
 */
import {
  forecastWeek,
  openNights,
  type CategoryForecast,
  type OpenNight,
  type TeamRow,
  type TeamTable,
  type WeekForecast,
} from "../../../shared/domain";
import { headToHead, teamsIn } from "../matchup-summary";
import { workedOutFact, yahooFact, type ReportSection } from "../report-section";
import { ownWeek, rosterToday, teamSnapshot } from "./report-actions-lineup";
import { pickupsOut, scalesOf } from "./report-actions-pickups";
import { addsOf, readActions, type ActionsRead, type PlayerPeriods } from "./report-actions-reads";
import { rosterOut } from "./report-actions-roster";
import { outlookOut } from "./report-outlook";

/** One category's projected finals and chance to win, or why it has none. */
function chanceOut(statId: string, one: CategoryForecast) {
  const id = `${statId}.chance`;
  return one.kind === "forecast"
    ? workedOutFact(id, "estimate", {
        chance: one.chance,
        settled: one.settled,
        projected: { mine: one.mine, theirs: one.theirs },
      })
    : workedOutFact(id, "not-checked", { chance: null, settled: false, reason: one.reason });
}

/** The matchup's score and where each category is heading; no opponent means no chances and no adds of theirs. */
function matchupOut(
  read: ActionsRead,
  table: TeamTable,
  teams: ReturnType<typeof teamsIn>,
  forecast: WeekForecast | null
) {
  const live = (row: TeamRow | undefined) => row?.games?.live ?? null;
  return {
    score: yahooFact(`${teams.named.teamKey}.score`, {
      ...headToHead(table, teams),
      gamesLive: { mine: live(teams.mine), theirs: live(teams.theirs) },
    }),
    categoryChances:
      forecast === null
        ? null
        : Object.fromEntries(
            Object.entries(forecast.categories).map(([statId, one]) => [
              statId,
              chanceOut(statId, one),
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
  const { weekly, season } = addsOf(read, teamKey);
  return yahooFact(`${teamKey}.addsLeft`, { thisWeek: weekly, thisSeason: season });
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
    caps: [rules.weeklyAddLimit, rules.seasonAddLimit],
    waiverDays: rules.waivers.days,
    moves: rules.teams.filter(({ teamKey }) => [mine?.teamKey, theirs?.teamKey].includes(teamKey)),
    days: week.ranges.map(({ days }) => days),
    schedules: Object.fromEntries(read.schedules),
    begun: [...read.begun].sort(),
    live: Object.fromEntries(read.live),
    pool: Object.fromEntries(available.pool.players.map((row) => [row.player.playerKey, row])),
    complete: [available.pool.complete, rostered.complete],
    totals: [periods(available.periods), periods(rostered)],
    rosteredPercents: Object.fromEntries(read.rosteredPercents),
  };
}

const openDayOut = ({ date, startingSlots, open, positions }: OpenNight) => ({
  date,
  startingSlots,
  open,
  positionsThatFit: positions,
});

/** `actions`: the user's matchup, adds and open slots, the user's players and the available ones. */
export const actionsSection: ReportSection = async (request, context) => {
  const { leagueKey, teamKey, punts, table, reportDate } = request;
  const categories = table.settings.categories;
  const teams = teamsIn(table, table, teamKey);
  const teamKeys = teams.theirs ? [teamKey, teams.theirs.teamKey] : [teamKey];
  const read = await readActions(context, { leagueKey, reportDate }, teamKeys);
  const roster = rosterToday(read, 0);
  const scales = scalesOf(read, categories);
  const own = ownWeek(read, scales.season);
  const nights = openNights(own);
  const snapshot = teams.theirs
    ? { ...own, theirs: teamSnapshot(read, 1, categories), punts }
    : null;
  const forecast = snapshot === null ? null : forecastWeek(snapshot);
  const balances = addsOf(read, teamKey);
  const inputs = { read, categories, punts, scales, own, nights, snapshot, balances };
  return {
    fetchedAt: read.fetchedAt,
    data: dataOf(read, teams),
    body: {
      today: read.today,
      ...matchupOut(read, table, teams, forecast),
      openLineupSlots: workedOutFact(
        `${teamKey}.openSlots`,
        nights === null ? "not-checked" : "verified",
        { weekEnds: read.week.week.end, days: nights?.map(openDayOut) ?? null }
      ),
      pool: poolOut(leagueKey, read),
      ...rosterOut(inputs, { teamKey, leagueKey, roster }),
      ...pickupsOut(inputs),
      ...(request.forScreen ? outlookOut(read, teams, forecast) : {}),
    },
  };
};
