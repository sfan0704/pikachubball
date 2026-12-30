/**
 * The day a daily report covers (FAN-221): the last NBA day that is over, so
 * a report never mixes finished games with ones still being played.
 */
import { liveSignal } from "./freshness";
import type { GameState } from "./game-state";

/** One NBA team's game: its US Eastern date and where it stands. */
export interface DatedGame {
  readonly date: string;
  readonly state: GameState;
}

/**
 * Whether a game is live or still ahead. A tip-off long past without a final
 * is a postponed game, which can't hold its date back forever.
 */
function isStillToFinish({ state }: DatedGame, now: number): boolean {
  const signal = liveSignal([state], now);
  return signal.gamesLive || signal.changesAt !== null;
}

/**
 * The latest date with a finished game and none still to finish, or null when
 * the games given hold no such date.
 */
export function lastFinishedDay(games: readonly DatedGame[], now: number): string | null {
  const open = new Set(games.filter((game) => isStillToFinish(game, now)).map(({ date }) => date));
  const finished = games
    .filter((game) => game.state.kind === "final" && !open.has(game.date))
    .map(({ date }) => date);
  return finished.reduce<string | null>(
    (latest, date) => (latest === null || date > latest ? date : latest),
    null
  );
}
