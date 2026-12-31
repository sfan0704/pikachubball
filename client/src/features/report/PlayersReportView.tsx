import type {
  NotPlayedPlayer,
  PlayersReport,
  ReadyReport,
  ReportedPlayer,
} from "@shared/api/daily-report";
import type { LeagueCategory } from "@shared/domain";
import { DetailsPanel } from "@/features/daily-stats/DetailsPanel";
import { InjuryTag } from "@/features/daily-stats/InjuryTag";
import { formatGameDate } from "@/features/daily-stats/player-detail-model";
import { toneAgainst } from "@/features/daily-stats/players-model";
import { cardValueText, UNAVAILABLE } from "@/features/league/categories";
import { cn } from "@/lib/utils";
import { CategoryCells, CategoryHeader, ROW_COLUMNS } from "./CategoryCells";
import { NAME_BUTTON } from "./name-button";
import { byFinding, notPlayedText, reportGameText } from "./player-findings";
import { DayNotice, NoteLine, ReportHeading } from "./ReportCard";
import { dayNotes } from "./report-day-text";
import { ReportPlayerDetails } from "./ReportPlayerDetails";
import { minutesText, usualMinutesText, type Note } from "./report-text";

interface PlayerLineProps {
  player: ReportedPlayer;
  notes: readonly Note[];
  categories: readonly LeagueCategory[];
  /** The player whose details the panel shows, outlined. */
  selected: boolean;
  onOpen: (playerKey: string) => void;
}

/** One player who played: the game, their minutes against normal, every category against season, and each finding. */
function PlayerLine({ player, notes, categories, selected, onOpen }: PlayerLineProps) {
  const { playerKey, line, form, findings } = player;
  const normal = findings.blowout.numbers.normalMinutes;
  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-[7px] rounded-2xl border bg-card px-3 py-2.5 md:gap-y-1.5 md:rounded-xl",
        ROW_COLUMNS,
        selected && "outline-2 outline-foreground"
      )}
      data-testid={`report-player-${playerKey}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
        <button
          type="button"
          aria-current={selected || undefined}
          onClick={() => onOpen(playerKey)}
          className={NAME_BUTTON}
        >
          {player.name}
        </button>
        <InjuryTag player={{ playerKey, injuryToday: player.injury.tag }} compact />
        <span className="whitespace-nowrap text-[0.6875rem] text-muted-foreground">
          {player.eligiblePositions.join(", ")} · {player.nbaTeam}
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap justify-between gap-x-2 gap-y-0.5 text-[0.6875rem] md:flex-col">
        <span className="text-muted-foreground">{reportGameText(line.game)}</span>
        <span>
          <b className="font-semibold">{minutesText(line.minutes.value)} min</b>
          {normal !== null && (
            <span className="text-muted-foreground"> normally {usualMinutesText(normal)}</span>
          )}
        </span>
      </div>
      <CategoryCells
        cells={categories.map((category) => {
          const value = line.stats[category.statId]?.value ?? null;
          const season = form.season.averages[category.statId]?.value ?? null;
          return {
            category,
            text: value === null ? UNAVAILABLE : cardValueText(category, value),
            tone: toneAgainst(category, value, season),
            punted: false,
          };
        })}
      />
      {notes.length > 0 && (
        <div className="flex flex-col gap-0.5 md:col-span-full">
          {notes.map((note) => (
            <NoteLine key={note.tag} note={note} />
          ))}
        </div>
      )}
    </li>
  );
}

/** The rest of the roster, each with why they didn't play. */
function DidNotPlay({ players }: { players: readonly NotPlayedPlayer[] }) {
  if (players.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2 pt-2">
      <ReportHeading>Didn&apos;t play</ReportHeading>
      <ul className="divide-y rounded-2xl border bg-card px-3 py-1" data-testid="report-not-played">
        {players.map((player) => (
          <li key={player.playerKey} className="flex items-baseline gap-2 py-2 text-[0.8125rem]">
            <span className="min-w-0 truncate font-semibold">{player.name}</span>
            <span className="text-[0.6875rem] text-muted-foreground">{player.nbaTeam}</span>
            <span className="ml-auto shrink-0 text-xs text-foreground/80">
              {notPlayedText(player)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface PlayersReportViewProps {
  report: ReadyReport<PlayersReport>;
  /** The player picked in the list; null until one is. */
  pickedKey: string | null;
  /** True from lg, where the details stay open beside the list. */
  showPanel: boolean;
  onOpenPlayer: (playerKey: string) => void;
}

/**
 * A team's last finished day: who played, those with a finding first, then who
 * didn't. From lg the picked player's details sit beside the list, the first
 * player's until one is picked.
 */
export function PlayersReportView({
  report,
  pickedKey,
  showPanel,
  onOpenPlayer,
}: PlayersReportViewProps) {
  const { categories, reportDate } = report;
  const rows = byFinding(report.players);
  const shown = showPanel
    ? (rows.find(({ player }) => player.playerKey === pickedKey) ?? rows[0])?.player
    : undefined;
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,31%)] lg:items-start lg:gap-5">
      <section
        aria-label="Who played"
        className="flex min-w-0 flex-col gap-2.5 md:rounded-2xl md:border md:bg-card md:p-4"
      >
        {dayNotes(report).map((note) => (
          <DayNotice key={note.tag} note={note} />
        ))}
        <div className="flex items-baseline justify-between gap-2 px-0.5">
          <ReportHeading>
            {formatGameDate(reportDate)} · {report.players.length} played
          </ReportHeading>
          <span className="whitespace-nowrap text-[0.6875rem] text-muted-foreground">
            vs season average
          </span>
        </div>
        {rows.length > 0 && (
          <div>
            <CategoryHeader second="Game" categories={categories} />
            <ul className="flex flex-col gap-2" data-testid="report-players">
              {rows.map(({ player, notes }) => (
                <PlayerLine
                  key={player.playerKey}
                  player={player}
                  notes={notes}
                  categories={categories}
                  selected={player.playerKey === shown?.playerKey}
                  onOpen={onOpenPlayer}
                />
              ))}
            </ul>
          </div>
        )}
        <DidNotPlay players={report.notPlayed} />
      </section>
      {shown !== undefined && (
        <DetailsPanel testId="report-panel">
          <ReportPlayerDetails player={shown} reportDate={reportDate} categories={categories} />
        </DetailsPanel>
      )}
    </div>
  );
}
