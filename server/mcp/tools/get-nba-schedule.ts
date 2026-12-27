import { leagueKeySchema, dateSchema, type NbaGame } from "../../../shared/api/daily-stats-values";
import { ValidationError } from "../../../shared/api/errors";
import { addDays } from "../../../shared/domain";
import { getSchedule } from "../../services/daily-stats-service";
import { requireAgentLeague } from "../agent-access";
import { AGENT_RULES, defineTool } from "../agent-tool";
import { withSource } from "../tool-values";

/** How far ahead Yahoo's schedule reaches from today, in days. */
const DAYS_AHEAD = 8;

/** Scores from one team's side, turned to home and away. */
function scores(isHome: boolean, own: number, opponent: number) {
  return isHome ? { homeScore: own, awayScore: opponent } : { homeScore: opponent, awayScore: own };
}

/** A game's state told from neither side: tip-off, and the score once it has one. */
function stateOf({ isHome, state }: NbaGame) {
  switch (state.kind) {
    case "scheduled":
      return { state: "scheduled", tipOff: state.tipOff };
    case "final":
      return {
        state: "final",
        tipOff: state.tipOff,
        ...scores(isHome, state.ownScore, state.opponentScore),
      };
    case "live": {
      const { progress } = state;
      return progress.kind === "clock"
        ? {
            state: "live",
            tipOff: state.tipOff,
            period: progress.period,
            clock: progress.clock,
            ...scores(isHome, progress.ownScore, progress.opponentScore),
          }
        : { state: "live", tipOff: state.tipOff, progress: progress.text };
    }
  }
}

/** One NBA game, told once with home and away, whichever team's schedule named it. */
function gameOf(nbaTeam: string, game: NbaGame) {
  const [home, away] = game.isHome ? [nbaTeam, game.opponent] : [game.opponent, nbaTeam];
  return { gameId: game.gameId, date: game.date, home, away, ...stateOf(game) };
}

/** `get_nba_schedule`: the NBA's games on each date of a range, and each team's game count. */
export const getNbaScheduleTool = defineTool({
  name: "get_nba_schedule",
  title: "Get the NBA schedule",
  description:
    "The NBA's games on each date from `from` to `to` (US Eastern dates, from yesterday to " +
    "about 8 days ahead; from defaults to today and to to the last date Yahoo gives): home " +
    "and away teams, tip-off, and state (scheduled, live, final). Also each NBA team's number " +
    "of games in the range, for streaming and games-left questions. A team no manager in the " +
    "league rosters may be missing. " +
    AGENT_RULES,
  input: {
    leagueKey: leagueKeySchema.describe("From list_leagues, for example 466.l.12345"),
    from: dateSchema.optional().describe("First US Eastern date, YYYY-MM-DD; today when left out"),
    to: dateSchema.optional().describe("Last US Eastern date, YYYY-MM-DD"),
  },
  async run(input, context) {
    const checked = await requireAgentLeague(context, input.leagueKey);
    const today = context.today();
    const from = input.from ?? today;
    const to = input.to ?? addDays(today, DAYS_AHEAD);
    if (from > to || from < addDays(today, -1) || to > addDays(today, DAYS_AHEAD)) {
      throw new ValidationError(
        `from and to must be in order, from ${addDays(today, -1)} to ${addDays(today, DAYS_AHEAD)}`
      );
    }
    const schedule = await getSchedule(context.dailyStats(), checked.leagueKey);
    const inRange = schedule.teams.map(({ nbaTeam, games }) => ({
      nbaTeam,
      games: games.filter((game) => game.date >= from && game.date <= to),
    }));
    const byDate = new Map<string, Map<string, ReturnType<typeof gameOf>>>();
    for (const { nbaTeam, games } of inRange) {
      for (const game of games) {
        const day = byDate.get(game.date) ?? new Map();
        day.set(game.gameId, gameOf(nbaTeam, game));
        byDate.set(game.date, day);
      }
    }
    return withSource([schedule.fetchedAt], {
      from,
      to,
      dates: [...byDate.keys()].sort().map((date) => ({
        date,
        games: [...(byDate.get(date)?.values() ?? [])],
      })),
      gamesByTeam: Object.fromEntries(
        inRange
          .map(({ nbaTeam, games }) => [nbaTeam, games.length] as const)
          .sort(([a], [b]) => a.localeCompare(b))
      ),
    });
  },
});
