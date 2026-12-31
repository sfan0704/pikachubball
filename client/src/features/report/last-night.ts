/** Which of a team's players the page lists for the last finished day, and why. */
import type {
  NotPlayedPlayer,
  PlayersReport,
  ReadyReport,
  ReportedPlayer,
} from "@shared/api/daily-report";
import { findingTags } from "./player-findings";
import { countText, isUnchecked } from "./report-text";

/** One team's day: who stands out, who missed a game, and a line on everyone else. */
export interface TeamNight {
  readonly noted: readonly { player: ReportedPlayer; tags: readonly string[] }[];
  readonly missed: readonly NotPlayedPlayer[];
  /** Null when everyone who played is listed. */
  readonly rest: string | null;
}

/** What to say about those who played and aren't listed. */
function restText(rest: readonly ReportedPlayer[], listed: number, unknown: number): string | null {
  const unchecked = rest.filter(({ findings: { cause: _cause, ...checks } }) =>
    Object.values(checks).some(isUnchecked)
  ).length;
  const usual = rest.length - unchecked;
  const who = (count: number) =>
    listed > 0 ? countText(count, "other") : countText(count, "player");
  const sentences = [
    usual > 0 ? `${who(usual)} played, with nothing unusual.` : null,
    unchecked > 0 ? `${who(unchecked)} played but couldn't be fully checked.` : null,
    unknown > 0 ? `Yahoo doesn't say whether ${countText(unknown, "player")} played.` : null,
  ].filter((sentence) => sentence !== null);
  return sentences.length === 0 ? null : sentences.join(" ");
}

/** A team's last finished day in short. */
export function teamNight(report: ReadyReport<PlayersReport>): TeamNight {
  const tagged = report.players.map((player) => ({ player, tags: findingTags(player) }));
  const noted = tagged.filter(({ tags }) => tags.length > 0);
  const quiet = tagged.filter(({ tags }) => tags.length === 0).map(({ player }) => player);
  const without = (reason: NotPlayedPlayer["reason"]) =>
    report.notPlayed.filter((player) => player.reason === reason);
  return {
    noted,
    missed: without("did-not-play"),
    rest: restText(quiet, noted.length, without("unavailable").length),
  };
}
