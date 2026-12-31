import { describe, expect, it } from "vitest";
import { dataFingerprint } from "../../../../server/mcp/report-section";
import { rotationsSection } from "../../../../server/mcp/tools/report-rotations";
import { NBA_TEAM_COUNT } from "../../../../shared/domain";
import {
  LEAGUE,
  playerKey,
  REPORT_DATE,
  rotationsOver,
  type RotationFailures,
  type RotationTestPlayer,
} from "../../../support/report-rotations";

type Json = Record<string, unknown>;
interface Body {
  readonly coverage: Json;
  readonly teams: (Json & { nbaTeam: string; players: Json[] })[];
}

const STEADY = [30, 30, 30, 30, 30, 30];

/** BOS: a free agent on the rise after a rostered regular went out, a new starter, and a steady player. */
const BOSTON: RotationTestPlayer[] = [
  { id: 1, nbaTeam: "BOS", minutes: [20, 20, 20, 28, 30, 27] },
  {
    id: 2,
    nbaTeam: "BOS",
    minutes: [32, 32, 32, null, null, null],
    injury: "O",
    rostered: true,
    startedOn: ["2026-12-01", "2026-12-02", "2026-12-03"],
  },
  { id: 3, nbaTeam: "BOS", minutes: STEADY, rostered: true, startedOn: [REPORT_DATE] },
  { id: 4, nbaTeam: "BOS", minutes: STEADY },
];

const MIAMI: RotationTestPlayer[] = [
  { id: 5, nbaTeam: "MIA", minutes: [30, 30, 30, 20, 20, 20], injury: "GTD" },
  { id: 6, nbaTeam: "MIA", minutes: [null, null, null, null, null, 9] },
];

/** One steady player on each of the other NBA teams. */
const OTHERS: RotationTestPlayer[] = Array.from({ length: NBA_TEAM_COUNT - 2 }, (_, index) => ({
  id: 100 + index,
  nbaTeam: `T${String.fromCharCode(65 + Math.floor(index / 26), 65 + (index % 26))}`,
  minutes: STEADY,
}));

const NBA = [...BOSTON, ...MIAMI, ...OTHERS];

async function run(players: RotationTestPlayer[] = NBA, failures: RotationFailures = {}) {
  const { context, request, source } = rotationsOver(players, failures);
  const result = await rotationsSection(request, context);
  const body = result.body as Body;
  const team = (name: string) => body.teams.find(({ nbaTeam }) => nbaTeam === name);
  return { result, body, team, source };
}

describe("the rotations section", () => {
  it("warns that Yahoo doesn't tell a new arrival from a regular who went out", async () => {
    const { result } = await run();

    expect(result.body).toMatchObject({
      tradedPlayers: expect.stringContaining("Check for a recent trade"),
    });
  });

  it("covers every NBA team, listing only players with a trend or a role change", async () => {
    const { body, team } = await run();

    expect(body.coverage).toMatchObject({
      id: `${LEAGUE}.rotationsCoverage`,
      teamsRead: NBA_TEAM_COUNT,
      teamsNotRead: [],
      playersListed: NBA.length,
      complete: true,
    });
    expect(body.coverage).not.toHaveProperty("warning");
    expect(body.teams.map(({ nbaTeam }) => nbaTeam)).toEqual(
      [...new Set(NBA.map(({ nbaTeam }) => nbaTeam))].sort()
    );
    expect(team("BOS")).toMatchObject({ latestGame: REPORT_DATE, playersChecked: 3 });
    expect(team("BOS")?.players.map((player) => player.playerKey)).toEqual([
      playerKey(1),
      playerKey(3),
    ]);
    expect(team("TAA")?.players).toEqual([]);
  });

  it("gives a free agent's rise with its numbers and the regular who was out", async () => {
    const { team } = await run();
    const riser = team("BOS")?.players[0];

    expect(riser).toEqual({
      playerKey: playerKey(1),
      name: "Player 1",
      eligiblePositions: ["SF"],
      owner: { kind: "freeAgent" },
      minutesTrend: {
        id: `${playerKey(1)}.minutesTrend`,
        source: "Pikachu rules",
        status: "verified",
        result: "yes",
        numbers: {
          direction: "up",
          recentMinutes: [28, 30, 27],
          earlierMedian: 20,
          earlierGames: 3,
        },
      },
      trendTeammateOut: {
        id: `${playerKey(1)}.minutesTrend.teammateOut`,
        source: "Pikachu rules",
        status: "verified",
        result: "yes",
        numbers: {
          outOn: ["2026-12-04", "2026-12-05", REPORT_DATE],
          playedOn: "2026-12-03",
          teammates: [{ playerKey: playerKey(2), name: "Player 2", normalMinutes: 32 }],
        },
      },
    });
  });

  it("gives a move into the starting five, and a fall without a teammate check", async () => {
    const { team } = await run();

    expect(team("BOS")?.players[1]).toMatchObject({
      owner: { kind: "team", teamName: "Team 1" },
      roleChange: {
        result: "yes",
        numbers: { started: true, startedPrevious: false, minutes: 30, previousMinutes: 30 },
      },
      roleTeammateOut: { result: "no", numbers: { teammates: [] } },
    });
    const faller = team("MIA")?.players[0];
    expect(faller).toMatchObject({
      injury: { tag: { designation: "GTD" } },
      minutesTrend: { numbers: { direction: "down" } },
    });
    expect(faller).not.toHaveProperty("trendTeammateOut");
  });

  it("counts the players a rule couldn't check", async () => {
    const { team } = await run();
    expect(team("MIA")).toMatchObject({
      playersChecked: 2,
      notChecked: { minutesTrend: 1, roleChange: 1 },
    });
  });

  it("leaves out a team it couldn't read, and says so", async () => {
    const { body, team } = await run(NBA, { logsOf: ["BOS"] });

    expect(team("BOS")).toBeUndefined();
    expect(team("MIA")?.players).toHaveLength(1);
    expect(body.coverage).toMatchObject({
      teamsRead: NBA_TEAM_COUNT - 1,
      teamsNotRead: ["BOS"],
      complete: false,
      warning: expect.stringContaining("29 of 30"),
    });
  });

  it("says when Yahoo's player list wasn't read to its end", async () => {
    const { body } = await run(NBA, { listFrom: 25 });
    expect(body.coverage).toMatchObject({
      complete: false,
      warning: expect.stringContaining("player list"),
    });
  });

  it("is incomplete when a whole team is missing from Yahoo's list", async () => {
    const { body } = await run(NBA.filter(({ nbaTeam }) => nbaTeam !== "MIA"));
    expect(body.coverage).toMatchObject({ teamsNotRead: [], complete: false });
  });

  it("leaves role changes unchecked when a date's starts fail, and keeps the trends", async () => {
    const { team } = await run(NBA, { startsOn: [REPORT_DATE] });

    expect(team("BOS")).toMatchObject({ notChecked: { roleChange: 3 } });
    expect(team("BOS")?.players.map((player) => player.playerKey)).toEqual([playerKey(1)]);
    expect(team("BOS")?.players[0]).toMatchObject({ roleChange: { status: "not-checked" } });
  });

  it("fails when Yahoo gives no game log at all", async () => {
    const teams = NBA.map(({ nbaTeam }) => nbaTeam);
    await expect(run(NBA, { logsOf: teams })).rejects.toThrow("Yahoo failed");
  });

  it("asks for starts only for the rotation, once per date", async () => {
    const { source } = await run();
    const dates = source.getFoulsAndStarts.mock.calls.map(([, date]) => date);
    const keys = source.getFoulsAndStarts.mock.calls.flatMap(([, , asked]) => asked);

    expect(new Set(dates).size).toBe(dates.length);
    expect(keys).not.toContain(playerKey(2));
  });

  it("has a team without a finished game, with nobody to check", async () => {
    const { team } = await run([...NBA, { id: 900, nbaTeam: "NEW", minutes: [] }]);
    expect(team("NEW")).toMatchObject({ latestGame: null, playersChecked: 0, players: [] });
  });

  it("gives the same output and fingerprint for the same data, whatever order Yahoo lists it in", async () => {
    const [first, again] = [await run(), await run([...NBA].reverse())];
    expect(again.body).toEqual(first.body);
    expect(dataFingerprint(again.result.data)).toBe(dataFingerprint(first.result.data));

    const changed = await run([...NBA.slice(1), { ...NBA[0], minutes: [20, 20, 20, 28, 30, 28] }]);
    expect(dataFingerprint(changed.result.data)).not.toBe(dataFingerprint(first.result.data));
  });
});
