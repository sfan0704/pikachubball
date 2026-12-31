import type {
  NotPlayedPlayer,
  PlayersReport,
  ReadyReport,
  ReportedPlayer,
} from "@shared/api/daily-report";
import { InjuryTag } from "@/features/daily-stats/InjuryTag";
import { teamNight } from "./last-night";
import { NAME_BUTTON } from "./name-button";
import { ReportCard, ReportHeading } from "./ReportCard";
import { minutesText, usualMinutesText } from "./report-text";

const ROW = "flex min-w-0 items-center gap-x-2 py-2 text-xs";

/** "Casey Knoll · Blowout · 21 min, normally 32": one line; the name opens the rest. */
function NotedLine({
  player,
  tags,
  onOpen,
}: {
  player: ReportedPlayer;
  tags: readonly string[];
  onOpen: (player: ReportedPlayer) => void;
}) {
  const normal = player.findings.blowout.numbers.normalMinutes;
  return (
    <li className={ROW}>
      <button type="button" className={NAME_BUTTON} onClick={() => onOpen(player)}>
        {player.name}
      </button>
      <InjuryTag player={{ playerKey: player.playerKey, injuryToday: player.injury.tag }} compact />
      <span className="min-w-0 flex-1 font-semibold">{tags.join(" · ")}</span>
      <span className="shrink-0 text-muted-foreground">
        <b className="font-semibold text-foreground">
          {minutesText(player.line.minutes.value)} min
        </b>
        {normal !== null && `, normally ${usualMinutesText(normal)}`}
      </span>
    </li>
  );
}

/** A player whose team played without them. */
function MissedLine({ player }: { player: NotPlayedPlayer }) {
  const injury = player.injury.tag;
  return (
    <li className={ROW}>
      <span className="min-w-0 truncate text-[0.8125rem] font-semibold">{player.name}</span>
      <InjuryTag player={{ playerKey: player.playerKey, injuryToday: injury }} compact />
      <span className="min-w-0 flex-1 truncate">{injury?.reason}</span>
      <span className="shrink-0 text-muted-foreground">Did not play</span>
    </li>
  );
}

interface TeamNightCardProps {
  title: string;
  report: ReadyReport<PlayersReport>;
  testId: string;
  onOpenPlayer: (player: ReportedPlayer) => void;
}

/** One team's last finished day: a line for each player who stands out, and one for the rest. */
export function TeamNightCard({ title, report, testId, onOpenPlayer }: TeamNightCardProps) {
  const { noted, missed, rest } = teamNight(report);
  const listed = noted.length + missed.length > 0;
  return (
    <ReportCard label={title}>
      <ReportHeading>{title}</ReportHeading>
      {listed && (
        <ul className="mt-1 divide-y" data-testid={testId}>
          {noted.map(({ player, tags }) => (
            <NotedLine key={player.playerKey} player={player} tags={tags} onOpen={onOpenPlayer} />
          ))}
          {missed.map((player) => (
            <MissedLine key={player.playerKey} player={player} />
          ))}
        </ul>
      )}
      <p className="mt-1.5 text-xs leading-normal text-muted-foreground">
        {report.players.length === 0 && missed.length === 0 ? "Nobody played." : rest}
      </p>
    </ReportCard>
  );
}
