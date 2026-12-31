import type { UseQueryResult } from "@tanstack/react-query";
import type { PlayersReport } from "@shared/api/daily-report";
import { DatasetState } from "@/features/daily-stats/DatasetState";
import { PaceCard } from "./PaceCard";
import { PickupsCard } from "./PickupsCard";
import type { PuntsSave } from "./PuntsPicker";
import { ReportMessage } from "./ReportCard";
import type { WeekReport } from "./week-report";
import { WeekScore } from "./WeekScore";
import { WeighCard } from "./WeighCard";

interface WeekReportViewProps {
  report: WeekReport;
  /** True while the rankings and drop checks for newly chosen punts load. */
  isRanking: boolean;
  /** The user's own players, whose findings are weighed. */
  players: Pick<UseQueryResult<PlayersReport>, "data" | "error" | "refetch">;
  /** The punts the user saved; null until they choose. */
  punts: readonly string[] | null;
  savePunts: PuntsSave;
  onOpenPlayer: (playerKey: string) => void;
  onPickLeague: () => void;
}

/** This week: the score, the pace, the players to weigh and the pickups. Two columns from lg. */
export function WeekReportView({
  report,
  isRanking,
  players,
  punts,
  savePunts,
  onOpenPlayer,
  onPickLeague,
}: WeekReportViewProps) {
  const { categories } = report;
  const drops = punts === null ? null : isRanking ? "loading" : report.dropSignals;
  return (
    <div className="flex flex-col gap-3.5">
      <WeekScore report={report} />
      {report.score.opponent === null && (
        <ReportMessage title="No opponent this week">
          There is no score or pace to show. Your players and pickups are below.
        </ReportMessage>
      )}
      <div className="flex flex-col gap-3.5 lg:grid lg:grid-cols-[minmax(0,26.25rem)_minmax(0,1fr)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-3.5">
          <PaceCard report={report} categories={categories} punts={punts ?? []} />
          <DatasetState query={players} onPickLeague={onPickLeague}>
            {(data) => (
              <WeighCard
                players={data.status === "ready" ? data.players : []}
                drops={drops}
                onOpenPlayer={onOpenPlayer}
              />
            )}
          </DatasetState>
        </div>
        <PickupsCard
          report={report}
          categories={categories}
          punts={punts}
          isRanking={isRanking}
          savePunts={savePunts}
        />
      </div>
    </div>
  );
}
