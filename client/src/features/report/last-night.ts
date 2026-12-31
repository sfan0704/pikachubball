/** Which of a team's players the page lists for the last finished day, and what it says about the rest. */
import type {
  NotPlayedPlayer,
  PlayersReport,
  ReadyReport,
  ReportedPlayer,
} from "@shared/api/daily-report";
import { shortName } from "@/features/daily-stats/matchup-board";
import { gameCauses, type GameCause } from "./player-findings";

/** A player whose game stood out, against their average. */
export interface NotedPlayer {
  readonly player: ReportedPlayer;
  readonly night: NonNullable<ReportedPlayer["night"]>;
  readonly causes: readonly GameCause[];
}

/** One team's day. */
export interface TeamNight {
  /** The most unusual game first. */
  readonly noted: readonly NotedPlayer[];
  /** A line each on everyone else: "Normal night: B. Knoll". */
  readonly rest: readonly string[];
}

function namesLine(label: string, players: readonly { readonly name: string }[]): string[] {
  return players.length === 0
    ? []
    : [`${label}: ${players.map(({ name }) => shortName(name)).join(", ")}`];
}

/** A team's last finished day in short. */
export function teamNight(report: ReadyReport<PlayersReport>): TeamNight {
  const compared: NotedPlayer[] = [];
  const uncompared: ReportedPlayer[] = [];
  for (const player of report.players) {
    if (player.night === null) {
      uncompared.push(player);
    } else {
      compared.push({ player, night: player.night, causes: gameCauses(player) });
    }
  }
  const isNoted = ({ night, causes }: NotedPlayer) => night.unusualness > 0 || causes.length > 0;
  const without = (reason: NotPlayedPlayer["reason"]) =>
    report.notPlayed.filter((player) => player.reason === reason);
  return {
    noted: compared.filter(isNoted).sort((a, b) => b.night.unusualness - a.night.unusualness),
    rest: [
      ...namesLine(
        "Normal night",
        compared.filter((entry) => !isNoted(entry)).map(({ player }) => player)
      ),
      ...namesLine("Too few games to compare", uncompared),
      ...namesLine("Did not play", without("did-not-play")),
      ...namesLine("Not known whether they played", without("unavailable")),
    ],
  };
}
