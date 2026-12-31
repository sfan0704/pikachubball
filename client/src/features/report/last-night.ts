/** Which of a team's players the report lists for the last finished day, and why. */
import type {
  NotPlayedPlayer,
  PlayersReport,
  ReadyReport,
  ReportedPlayer,
} from "@shared/api/daily-report";
import { gameNotes, sellHighNote, trendNote } from "./player-findings";
import { countText, isUnchecked, listText, type Note } from "./report-text";

/** Whose players: the user's have their trends weighed further down the page, the opponent's don't. */
export type Side = "mine" | "theirs";

/** One team's day: who has something to explain, who missed a game, and a line on everyone else. */
export interface TeamNight {
  readonly explained: readonly { player: ReportedPlayer; notes: readonly Note[] }[];
  readonly missed: readonly NotPlayedPlayer[];
  /** Null when everyone who played is listed. */
  readonly rest: string | null;
}

function wasUnchecked({ findings }: ReportedPlayer): boolean {
  const { blowout, foulTrouble, roleChange } = findings;
  return [blowout, foulTrouble, roleChange].some(isUnchecked);
}

/** What to say about those who played and aren't listed. */
function restText(rest: readonly ReportedPlayer[], side: Side): string | null {
  const weighed =
    side === "theirs"
      ? []
      : rest.filter(({ findings }) => trendNote(findings) ?? sellHighNote(findings));
  const plain = rest.filter((player) => !weighed.includes(player));
  const unchecked = plain.filter(wasUnchecked).length;
  const usual = plain.length - unchecked;
  const sentences = [
    usual > 0 ? `${countText(usual, "other")} played, with nothing to explain.` : null,
    unchecked > 0 ? `${countText(unchecked, "other")} played but couldn't be fully checked.` : null,
    weighed.length > 0
      ? `${listText(weighed.map(({ name }) => name))}: see Players to weigh.`
      : null,
  ].filter((sentence) => sentence !== null);
  return sentences.length === 0 ? null : sentences.join(" ");
}

/** A team's last finished day in short. */
export function teamNight(report: ReadyReport<PlayersReport>, side: Side): TeamNight {
  const noted = report.players.map((player) => {
    const trend = side === "theirs" ? trendNote(player.findings) : null;
    return { player, notes: [...gameNotes(player), ...(trend ? [trend] : [])] };
  });
  const quiet = noted.filter(({ notes }) => notes.length === 0).map(({ player }) => player);
  return {
    explained: noted.filter(({ notes }) => notes.length > 0),
    missed: report.notPlayed.filter(({ reason }) => reason === "did-not-play"),
    rest: restText(quiet, side),
  };
}
