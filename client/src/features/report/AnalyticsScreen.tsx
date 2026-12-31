import { useState, type ReactNode } from "react";
import type { PlayersReport, ReadyReport, ReportedPlayer } from "@shared/api/daily-report";
import { usePlayersReport } from "@/api/daily-report-hooks";
import { DatasetState } from "@/features/daily-stats/DatasetState";
import { DetailSheet } from "@/features/daily-stats/DetailSheet";
import { FreshnessLabel } from "@/features/daily-stats/FreshnessLabel";
import { formatGameDate } from "@/features/daily-stats/player-detail-model";
import { useNow } from "@/features/league/useNow";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { TeamNightCard } from "./LastNight";
import { DayNotice, ReportMessage } from "./ReportCard";
import { dayNotes, NO_REPORT } from "./report-day-text";
import { ReportPlayerDetails } from "./ReportPlayerDetails";
import { Today } from "./Today";
import { useWeekReport } from "./useWeekReport";

/** One of the page's two parts, with its date or period beside the title. */
function Part({ title, when, children }: { title: string; when?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2 px-0.5">
        <h1 className="text-base font-bold">{title}</h1>
        {when !== undefined && <span className="text-xs text-muted-foreground">{when}</span>}
      </div>
      {children}
    </section>
  );
}

/** The player whose details are open, with the report they came from. */
interface Picked {
  readonly player: ReportedPlayer;
  readonly report: ReadyReport<PlayersReport>;
}

interface LastNightProps {
  mine: ReadyReport<PlayersReport>;
  theirs: ReturnType<typeof usePlayersReport>;
  onPick: (picked: Picked) => void;
  onPickLeague: () => void;
}

/** "Last night": the user's team, then this week's opponent, on the last finished day. */
function LastNight({ mine, theirs, onPick, onPickLeague }: LastNightProps) {
  return (
    <Part
      title={mine.yesterday === "reported" ? "Last night" : "Last games"}
      when={formatGameDate(mine.reportDate)}
    >
      {dayNotes(mine).map((note) => (
        <DayNotice key={note.tag} note={note} />
      ))}
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:items-start">
        <TeamNightCard
          title="Your players"
          report={mine}
          side="mine"
          onOpenPlayer={(player) => onPick({ player, report: mine })}
        />
        <DatasetState query={theirs} onPickLeague={onPickLeague}>
          {(report) =>
            report.status !== "ready" || report.team === null ? null : (
              <TeamNightCard
                title={`${report.team.teamName}, your opponent`}
                report={report}
                side="theirs"
                onOpenPlayer={(player) => onPick({ player, report })}
              />
            )
          }
        </DatasetState>
      </div>
    </Part>
  );
}

interface ToDoProps {
  mine: ReadyReport<PlayersReport>;
  week: ReturnType<typeof useWeekReport>;
  onPick: (picked: Picked) => void;
  onPickLeague: () => void;
}

/** "What to do today", once the slower read of the available players is in. */
function ToDo({ mine, week, onPick, onPickLeague }: ToDoProps) {
  const open = (playerKey: string) => {
    const player = mine.players.find((entry) => entry.playerKey === playerKey);
    if (player) {
      onPick({ player, report: mine });
    }
  };
  return (
    <Part title="What to do today">
      <DatasetState query={week.query} onPickLeague={onPickLeague}>
        {(report) =>
          report.status !== "ready" ? null : (
            <Today
              report={report}
              isRanking={week.actions.isPlaceholderData}
              players={mine.players}
              punts={week.punts}
              savePunts={week.savePunts}
              onOpenPlayer={open}
            />
          )
        }
      </DatasetState>
    </Part>
  );
}

interface AnalyticsScreenProps {
  leagueKey: string;
  teamKey: string;
  onPickLeague: () => void;
}

/** Analytics: the league's daily report on one page, from the same rules as the agents' report. */
export function AnalyticsScreen({ leagueKey, teamKey, onPickLeague }: AnalyticsScreenProps) {
  const now = useNow();
  const isPhone = useBreakpoint() === "phone";
  const [picked, setPicked] = useState<Picked | null>(null);
  const mine = usePlayersReport(leagueKey, teamKey, "my_players");
  const theirs = usePlayersReport(leagueKey, teamKey, "opponent_players");
  const week = useWeekReport(leagueKey, teamKey);
  return (
    <div className="flex flex-col gap-6">
      <FreshnessLabel sources={[mine, theirs, week.actions]} now={now} />
      <DatasetState query={mine} onPickLeague={onPickLeague}>
        {(report) =>
          report.status === "ready" ? (
            <>
              <LastNight
                mine={report}
                theirs={theirs}
                onPick={setPicked}
                onPickLeague={onPickLeague}
              />
              <ToDo mine={report} week={week} onPick={setPicked} onPickLeague={onPickLeague} />
            </>
          ) : (
            <ReportMessage title={NO_REPORT[report.status].title}>
              {NO_REPORT[report.status].text}
            </ReportMessage>
          )
        }
      </DatasetState>
      <DetailSheet
        open={picked !== null}
        side={isPhone ? "bottom" : "right"}
        testId="report-player-detail"
        onClose={() => setPicked(null)}
      >
        {picked && (
          <ReportPlayerDetails
            player={picked.player}
            reportDate={picked.report.reportDate}
            categories={picked.report.categories}
          />
        )}
      </DetailSheet>
    </div>
  );
}
