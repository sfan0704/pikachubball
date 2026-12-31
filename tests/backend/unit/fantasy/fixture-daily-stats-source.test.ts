import { describe, expect, it } from "vitest";
import { addDays, appearance } from "../../../../shared/domain";
import type { DailyStatsSource } from "../../../../server/fantasy/daily-stats-source";
import { FixtureDailyStatsSource } from "../../../../server/fantasy/fixture/fixture-daily-stats-source";
import { fixedClock } from "../../../support/clock";

const LEAGUE = "466.l.100000";
const TEAM = `${LEAGUE}.t.11`;
const TODAY = "2026-11-11";
// 8 pm Eastern on a Wednesday.
const source: DailyStatsSource = new FixtureDailyStatsSource(
  fixedClock("2026-11-12T01:00:00.000Z")
);

describe("the fixture daily-stats source", () => {
  it("dates today in US Eastern time", async () => {
    const day = await source.getTeamDay(LEAGUE, TEAM, TODAY);

    expect(day).toMatchObject({ teamKey: TEAM, date: TODAY });
  });

  it("shows every kind of player day today, plus bench and IL", async () => {
    const { players } = await source.getTeamDay(LEAGUE, TEAM, TODAY);

    expect(new Set(players.map((entry) => appearance(entry.line)))).toEqual(
      new Set(["played", "noGame", "didNotPlay", "notYetPlayed", "unavailable"])
    );
    expect(players.filter((entry) => !entry.isStartingSlot).map((entry) => entry.slot)).toEqual([
      "BN",
      "BN",
      "IL",
    ]);
  });

  it("has a live, a final and a not-started game today in the game logs", async () => {
    const { players } = await source.getGameLogs(LEAGUE, [
      "466.p.11101",
      "466.p.11102",
      "466.p.11103",
    ]);

    const today = players.map((player) => player.games.find((game) => game.date === TODAY));
    expect(today.map((game) => game?.state.kind)).toEqual(["live", "final", "scheduled"]);
  });

  it("gives each game-log game the same line as the player's team day", async () => {
    const day = await source.getTeamDay(LEAGUE, TEAM, TODAY);
    const keys = day.players.map((entry) => entry.player.playerKey);
    const { players } = await source.getGameLogs(LEAGUE, keys);

    for (const entry of day.players) {
      const log = players.find((player) => player.playerKey === entry.player.playerKey);
      const game = log?.games.find((candidate) => candidate.date === TODAY);
      if (game) {
        expect(game.line).toEqual(entry.line);
      } else {
        expect(appearance(entry.line)).toBe("noGame");
      }
    }
  });

  it("has an injured player today and one out on IL", async () => {
    const { players } = await source.getTeamDay(LEAGUE, TEAM, TODAY);

    expect(players.map((entry) => entry.player.injuryToday?.designation).filter(Boolean)).toEqual([
      "GTD",
      "O",
    ]);
  });

  it("swaps the dropped player for the added one on the Saturday before this week", async () => {
    const before = await source.getTeamDay(LEAGUE, TEAM, "2026-11-06");
    const after = await source.getTeamDay(LEAGUE, TEAM, "2026-11-07");
    const { transactions } = await source.getTransactions(LEAGUE, TEAM);

    const [addDrop] = transactions;
    const added = addDrop.players.find((move) => move.move === "add")?.playerKey;
    const dropped = addDrop.players.find((move) => move.move === "drop")?.playerKey;
    expect(before.players.map((entry) => entry.player.playerKey)).toContain(dropped);
    expect(after.players.map((entry) => entry.player.playerKey)).toContain(added);
    expect(after.players.map((entry) => entry.player.playerKey)).not.toContain(dropped);
    expect(addDrop.at).toBe("2026-11-07T18:00:00.000Z");
  });

  it("pages every team's moves, newest first, with player and team names", async () => {
    const first = await source.getTransactionPage(LEAGUE, {
      teamKey: null,
      types: "all",
      start: 0,
    });
    const second = await source.getTransactionPage(LEAGUE, {
      teamKey: null,
      types: "all",
      start: 25,
    });
    const own = await source.getTransactionPage(LEAGUE, { teamKey: TEAM, types: "all", start: 0 });

    expect(first.transactions).toHaveLength(25);
    expect(first.nextStart).toBe(25);
    expect(second.nextStart).toBeNull();
    const times = [...first.transactions, ...second.transactions].map((move) => move.at);
    expect(times).toEqual([...times].sort().reverse());
    expect(own.transactions).toHaveLength(2);
    expect(own.transactions[0].players[0]).toMatchObject({
      name: expect.any(String),
      to: { kind: "team", teamKey: TEAM, teamName: expect.stringMatching(/^Team \d+$/) },
    });
    await expect(
      source.getTransactionPage(LEAGUE, { teamKey: `${LEAGUE}.t.99`, types: "all", start: 0 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("has a pending claim and a trade the next team proposed, both with the team", async () => {
    const pending = await source.getPendingMoves(LEAGUE, TEAM);

    expect(pending.teamKey).toBe(TEAM);
    expect(pending.waiverClaims).toEqual([
      expect.objectContaining({ status: "pending", faabBid: 7, processesOn: "2026-11-12" }),
    ]);
    const [trade] = pending.trades;
    expect(trade).toMatchObject({
      status: "proposed",
      proposer: { teamKey: `${LEAGUE}.t.12`, teamName: "Team 12" },
      receiver: { teamKey: TEAM },
      userCanRespond: true,
    });
    expect(trade?.players.map((player) => [player.from, player.to])).toEqual([
      [`${LEAGUE}.t.12`, TEAM],
      [TEAM, `${LEAGUE}.t.12`],
    ]);
    await expect(source.getPendingMoves(LEAGUE, `${LEAGUE}.t.99`)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("keeps a page to trades, or to adds and drops", async () => {
    const all = await source.getTransactionPage(LEAGUE, { teamKey: null, types: "all", start: 0 });
    const trades = await source.getTransactionPage(LEAGUE, {
      teamKey: null,
      types: "trades",
      start: 0,
    });
    const addsAndDrops = await source.getTransactionPage(LEAGUE, {
      teamKey: null,
      types: "addsAndDrops",
      start: 0,
    });

    // The fixture league makes no trades.
    expect(trades).toMatchObject({ transactions: [], nextStart: null });
    expect(addsAndDrops.transactions.length).toBeGreaterThan(0);
    expect(addsAndDrops.transactions.some((move) => move.kind === "trade")).toBe(false);
    expect(all.transactions.length).toBeGreaterThanOrEqual(addsAndDrops.transactions.length);
  });

  it("starts slot 11 in slot 9's spot on its team's first game of the week only", async () => {
    const slotsOn = async (date: string) =>
      (await source.getTeamDay(LEAGUE, TEAM, date)).players
        .filter((entry) => ["466.p.11109", "466.p.11111"].includes(entry.player.playerKey))
        .map((entry) => [entry.slot, entry.isStartingSlot]);

    // Monday Nov 9 is GSW's first game of the week; Wednesday is its next.
    expect(await slotsOn("2026-11-09")).toEqual([
      ["BN", false],
      ["Util", true],
    ]);
    expect(await slotsOn(TODAY)).toEqual([
      ["Util", true],
      ["BN", false],
    ]);
  });

  it("lists dropped players on waivers until tomorrow", async () => {
    const page = await source.listPlayers(LEAGUE, {
      status: "waivers",
      sort: "actualRank",
      start: 0,
    });

    expect(page.players).toHaveLength(14);
    expect(page.players[0].ownership).toEqual({ kind: "waivers", clearsOn: "2026-11-12" });
    expect(page.hasMore).toBe(false);
  });

  it("ranks each listed player in the whole pool for the sort, with some unranked", async () => {
    const ranks = async (sort: "actualRank" | "overallRank") =>
      (await source.listPlayers(LEAGUE, { status: "available", sort, start: 0 })).players.map(
        (row) => row.rank
      );

    const actual = await ranks("actualRank");
    const overall = await ranks("overallRank");

    const ranked = actual.filter((rank) => rank !== null);
    expect(ranked).toEqual([...ranked].sort((a, b) => a - b));
    // Rostered players hold the best ranks, so the first free agent's is well below 1.
    expect(ranked[0]).toBeGreaterThan(1);
    expect(actual).toContain(null);
    expect(overall).not.toEqual(actual);
  });

  it("orders the pool by a recent period's rank, still showing the season rank", async () => {
    const keysAndRanks = async (rankPeriod: "season" | "last7" | "last30") =>
      (
        await source.listPlayers(LEAGUE, {
          status: "available",
          sort: "actualRank",
          rankPeriod,
          start: 0,
        })
      ).players.map((row) => ({ key: row.player.playerKey, rank: row.rank }));

    const season = await keysAndRanks("season");
    const week = await keysAndRanks("last7");
    const month = await keysAndRanks("last30");

    expect(week.map(({ key }) => key)).not.toEqual(season.map(({ key }) => key));
    expect(month.map(({ key }) => key)).not.toEqual(week.map(({ key }) => key));
    const ranked = month.map(({ rank }) => rank).filter((rank) => rank !== null);
    expect(ranked).not.toEqual([...ranked].sort((a, b) => a - b));
  });

  it("pages owned players by 25, filtered by position and search", async () => {
    const first = await source.listPlayers(LEAGUE, {
      status: "owned",
      sort: "overallRank",
      start: 0,
    });
    const centers = await source.listPlayers(LEAGUE, {
      status: "owned",
      sort: "actualRank",
      start: 0,
      position: "C",
    });
    const search = await source.listPlayers(LEAGUE, {
      status: "available",
      sort: "actualRank",
      start: 0,
      search: "rivers 30",
    });
    const guards = await source.listPlayers(LEAGUE, {
      status: "available",
      sort: "actualRank",
      start: 0,
      position: "G",
    });

    expect(first).toMatchObject({ start: 0, hasMore: true });
    expect(first.players).toHaveLength(25);
    expect(centers.players.every((row) => row.player.positions.includes("C"))).toBe(true);
    expect(search.players.map((row) => row.player.name)).toEqual(["Devon Rivers 30"]);
    expect(
      guards.players.every((row) => row.player.positions.some((p) => ["PG", "SG"].includes(p)))
    ).toBe(true);
  });

  it("reports no games played for a player who is out", async () => {
    const { players } = await source.getPlayerStats(LEAGUE, "season", [
      "466.p.11113",
      "466.p.11101",
    ]);

    expect(players.map((player) => player.gamesPlayed)).toEqual([0, 12]);
    expect(appearance(players[0].line)).toBe("didNotPlay");
  });

  it("gives fouls and starts to players who played, and why there are none to the rest", async () => {
    const { players: roster } = await source.getTeamDay(LEAGUE, TEAM, "2026-11-10");
    const keys = roster.map((entry) => entry.player.playerKey);

    const { players } = await source.getFoulsAndStarts(LEAGUE, "2026-11-10", keys);

    expect(players.map((player) => player.playerKey)).toEqual(keys);
    expect(players.map((player) => player.fouls.kind === "value")).toEqual(
      roster.map((entry) => appearance(entry.line) === "played")
    );
    const starts = players.flatMap(({ started }) => ("value" in started ? [started.value] : []));
    expect(new Set(starts)).toEqual(new Set([true, false]));
  });

  it("names every drafted player, and no player it doesn't have", async () => {
    const draft = await source.getDraft(LEAGUE);
    const keys = draft.picks.slice(0, 3).map((pick) => pick.playerKey);

    const { players } = await source.getPlayerNames(LEAGUE, keys);

    expect(players.map((player) => player.playerKey)).toEqual(keys);
    expect(players.every((player) => player.name.length > 0)).toBe(true);
    await expect(source.getPlayerNames(LEAGUE, ["466.p.1"])).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("gives the same rostered % by player key as in the player list", async () => {
    const page = await source.listPlayers(LEAGUE, {
      status: "available",
      sort: "actualRank",
      start: 0,
    });
    const listed = page.players.map(({ player, rostered }) => ({
      playerKey: player.playerKey,
      percent: rostered.percent,
    }));
    const keys = listed.map(({ playerKey }) => playerKey);
    expect(await source.getRosteredPercents(LEAGUE, keys)).toEqual({ players: listed });
  });

  it("drafts eleven snake rounds and puts today in week 5", async () => {
    const draft = await source.getDraft(LEAGUE);
    const { weeks } = await source.getWeeks(LEAGUE);
    const schedule = await source.getSchedule(LEAGUE);

    expect(draft.picks).toHaveLength(154);
    expect(draft.picks[14]).toMatchObject({ pick: 15, round: 2, teamKey: `${LEAGUE}.t.14` });
    expect(weeks[4]).toEqual({ week: 5, start: "2026-11-09", end: "2026-11-15" });
    expect(schedule.teams).toHaveLength(8);
    // Like Yahoo's schedule, it starts yesterday so every US time zone's tonight is in it.
    const yesterday = addDays(TODAY, -1);
    expect(schedule.teams.every((team) => team.games.every((game) => game.date >= yesterday))).toBe(
      true
    );
  });

  it("lists older games from a date, as far back as its game logs reach", async () => {
    const recent = await source.getSchedule(LEAGUE, addDays(TODAY, -5));
    const dates = recent.teams.flatMap((team) => team.games.map((game) => game.date));
    expect(dates.some((date) => date < addDays(TODAY, -1))).toBe(true);
    expect(dates.every((date) => date >= addDays(TODAY, -5))).toBe(true);
    const longAgo = await source.getSchedule(LEAGUE, addDays(TODAY, -60));
    const earliest = longAgo.teams.flatMap((team) => team.games.map((game) => game.date)).sort()[0];
    expect(earliest).toBe(addDays(TODAY, -14));
  });
});
