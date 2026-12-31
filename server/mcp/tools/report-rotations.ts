/**
 * The report's rotations section (FAN-227): across every NBA team, whose
 * minutes are rising or falling and who moved between starting and the bench,
 * as of each team's latest game up to the report date.
 */
import {
  minutesOf,
  NBA_TEAM_COUNT,
  rotationFindings,
  type Check,
  type RotationFindings,
  type TeammateOutNumbers,
} from "../../../shared/domain";
import type { PoolPlayer } from "../player-pool";
import { findingFact, yahooFact, type ReportSection } from "../report-section";
import { readRotations, type RotationsRead, type TeamRotation } from "./report-rotations-reads";

/** A player of the rotation with every rule's answer. */
interface Assessed {
  readonly row: PoolPlayer;
  readonly findings: RotationFindings;
}

/** The listed player behind a key; every rotation player comes from that list, so none is a bug. */
function rowOf({ listed }: RotationsRead, playerKey: string): PoolPlayer {
  const row = listed.get(playerKey);
  if (row === undefined) {
    throw new Error(`The rotations section never listed player ${playerKey}`);
  }
  return row;
}

/** Whether a regular at the same position was out, naming them. */
function teammateFact(read: RotationsRead, id: string, check: Check<TeammateOutNumbers>) {
  const teammates = check.numbers.teammates.map((mate) => ({
    ...mate,
    name: rowOf(read, mate.playerKey).player.name,
  }));
  return findingFact(id, { ...check, numbers: { ...check.numbers, teammates } });
}

/** One player with a trend or a role change. A measured no and a missing injury tag are left out, for size. */
function playerOut(read: RotationsRead, { row, findings }: Assessed) {
  const { player, ownership } = row;
  const { minutesTrend, roleChange, risingTeammateOut, startingTeammateOut } = findings;
  const { playerKey } = player;
  const trendId = `${playerKey}.minutesTrend`;
  const roleId = `${playerKey}.roleChange`;
  return {
    playerKey,
    name: player.name,
    eligiblePositions: player.positions,
    owner: ownership,
    ...(player.injuryToday === null
      ? {}
      : { injury: yahooFact(`${playerKey}.injury`, { tag: player.injuryToday }) }),
    ...(minutesTrend.result === "no" ? {} : { minutesTrend: findingFact(trendId, minutesTrend) }),
    ...(risingTeammateOut === null
      ? {}
      : { trendTeammateOut: teammateFact(read, `${trendId}.teammateOut`, risingTeammateOut) }),
    ...(roleChange.result === "no" ? {} : { roleChange: findingFact(roleId, roleChange) }),
    ...(startingTeammateOut === null
      ? {}
      : { roleTeammateOut: teammateFact(read, `${roleId}.teammateOut`, startingTeammateOut) }),
  };
}

/** One NBA team: how many players were checked, and those with a trend or a role change. */
function teamOut(read: RotationsRead, { nbaTeam, players, latestGame, rotation }: TeamRotation) {
  const assess = (date: string) =>
    rotation.map((player) => ({
      row: rowOf(read, player.playerKey),
      findings: rotationFindings(
        player,
        players,
        date,
        (playerKey, day) => read.starts.get(day)?.get(playerKey) ?? null
      ),
    }));
  const assessed = latestGame === null ? [] : assess(latestGame);
  const count = (rule: "minutesTrend" | "roleChange") =>
    assessed.filter(({ findings }) => findings[rule].result === "not-checked").length;
  return {
    nbaTeam,
    latestGame,
    playersChecked: assessed.length,
    notChecked: { minutesTrend: count("minutesTrend"), roleChange: count("roleChange") },
    players: assessed
      .filter(
        ({ findings }) =>
          findings.minutesTrend.result === "yes" || findings.roleChange.result === "yes"
      )
      .sort((a, b) => (a.row.player.playerKey < b.row.player.playerKey ? -1 : 1))
      .map((player) => playerOut(read, player)),
  };
}

/** Which NBA teams were read, said plainly when it isn't all of them. */
function coverageOut(
  leagueKey: string,
  { listed, listComplete, teams, teamsNotRead }: RotationsRead
) {
  const complete = listComplete && teamsNotRead.length === 0 && teams.length >= NBA_TEAM_COUNT;
  return yahooFact(`${leagueKey}.rotationsCoverage`, {
    teamsRead: teams.length,
    teamsNotRead,
    playersListed: listed.size,
    complete,
    ...(complete
      ? {}
      : {
          warning: listComplete
            ? `Only ${teams.length} of ${NBA_TEAM_COUNT} NBA teams could be read`
            : "Yahoo's player list wasn't read to its end: any team may miss players",
        }),
  });
}

/** The Yahoo data the section's facts come from, for the report's fingerprint: only the parts the rules use. */
function dataOf(
  { listed, listComplete, teams, teamsNotRead, starts }: RotationsRead,
  date: string
) {
  return {
    listed: Object.fromEntries(
      [...listed].map(([playerKey, { player, ownership }]) => [playerKey, { player, ownership }])
    ),
    logs: Object.fromEntries(
      teams.flatMap(({ players }) =>
        players.map(({ playerKey, log }) => [
          playerKey,
          log
            .filter((game) => game.state.kind === "final" && game.date <= date)
            .map((game) => [game.date, game.state, minutesOf(game)]),
        ])
      )
    ),
    starts: Object.fromEntries(
      [...starts].map(([day, players]) => [day, Object.fromEntries(players)])
    ),
    listComplete,
    teamsNotRead,
  };
}

/**
 * Yahoo gives a traded player the new team's schedule, with the minutes they
 * played for the old one filled in by date, and says nothing about the trade.
 * The rules can't tell, so the result says it (found live, FAN-227).
 */
const TRADED_PLAYERS_NOTE =
  "Yahoo lists a traded player's earlier games as if played for the new team. So a regular named " +
  "in trendTeammateOut or roleTeammateOut may be a new arrival who never played for this team, and " +
  "a traded player's own trend may mix two teams. Check for a recent trade before giving either " +
  "as a reason.";

/** `rotations`: minutes trends and role changes on every NBA team, whoever rosters the players. */
export const rotationsSection: ReportSection = async ({ leagueKey, reportDate }, context) => {
  const read = await readRotations(context.dailyStats(), { leagueKey, reportDate });
  return {
    fetchedAt: read.fetchedAt,
    data: dataOf(read, reportDate),
    body: {
      coverage: coverageOut(leagueKey, read),
      tradedPlayers: TRADED_PLAYERS_NOTE,
      teams: read.teams.map((team) => teamOut(read, team)),
    },
  };
};
