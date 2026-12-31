import type {
  NotPlayedPlayer,
  PlayersReport,
  ReadyReport,
  ReportedPlayer,
} from "@shared/api/daily-report";
import { InjuryTag } from "@/features/daily-stats/InjuryTag";
import { cn } from "@/lib/utils";
import { teamNight } from "./last-night";
import { NAME_BUTTON } from "./name-button";
import { ReportCard, ReportHeading } from "./ReportCard";
import type { Fact } from "./player-findings";

const ROW = "flex min-w-0 items-center gap-x-2 py-2 text-xs";

/** Good and bad nights as Players colors them against the season average. */
const TONE = {
  better: "text-[#15803D] dark:text-green-400",
  worse: "text-[#DC2626] dark:text-red-400",
} as const;

/** "31 PTS, normally 17.4": the fact, then the numbers behind it. */
function FactLine({ fact }: { fact: Fact }) {
  return (
    <li>
      <b className={cn("font-semibold", fact.tone === null ? "text-foreground" : TONE[fact.tone])}>
        {fact.label}
      </b>
      {fact.tone === null ? " · " : ", "}
      {fact.detail}
    </li>
  );
}

/** A player who stands out, beside a line for each reason; the name opens the rest. */
function NotedLine({
  player,
  facts,
  onOpen,
}: {
  player: ReportedPlayer;
  facts: readonly Fact[];
  onOpen: (player: ReportedPlayer) => void;
}) {
  return (
    <li className="flex min-w-0 items-start justify-between gap-x-3 py-2 text-xs">
      <span className="flex max-w-[55%] shrink-0 items-center gap-x-2">
        <button type="button" className={NAME_BUTTON} onClick={() => onOpen(player)}>
          {player.name}
        </button>
        <InjuryTag
          player={{ playerKey: player.playerKey, injuryToday: player.injury.tag }}
          compact
        />
      </span>
      <ul className="min-w-0 space-y-1 pt-0.5 text-right text-muted-foreground">
        {facts.map((fact) => (
          <FactLine key={fact.label} fact={fact} />
        ))}
      </ul>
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
          {noted.map(({ player, facts }) => (
            <NotedLine key={player.playerKey} player={player} facts={facts} onOpen={onOpenPlayer} />
          ))}
          {missed.map((player) => (
            <MissedLine key={player.playerKey} player={player} />
          ))}
        </ul>
      )}
      <p className="mt-1.5 text-xs leading-normal text-muted-foreground">
        {!listed && rest === null ? "Nobody had a game." : rest}
      </p>
    </ReportCard>
  );
}
