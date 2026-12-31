// Finished games for the daily report's rules, with only the numbers they read.
import { lineOf, measured, missingLine, type ReportGame } from "../../shared/domain";

/** A finished game: the player's minutes (null for a game sat out) and the final margin. */
export function finalGame(date: string, minutes: number | null, margin = 5): ReportGame {
  return {
    date,
    state: {
      kind: "final",
      tipOff: `${date}T23:00:00.000Z`,
      result: margin >= 0 ? "W" : "L",
      ownScore: 110 + margin,
      opponentScore: 110,
    },
    line: minutes === null ? missingLine("didNotPlay") : lineOf({ "2": measured(minutes) }),
  };
}

/** Close games on consecutive December dates from the 1st, with the given minutes; null sat out. */
export const decemberGames = (...minutes: (number | null)[]) =>
  minutes.map((value, index) => finalGame(`2026-12-${String(index + 1).padStart(2, "0")}`, value));
