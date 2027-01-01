import { useState } from "react";
import type {
  NoReportStatus,
  PlayersReport,
  ReadyReport,
  ReportedPlayer,
} from "@shared/api/daily-report";
import { usePlayersReport } from "@/api/daily-report-hooks";
import { DatasetState } from "@/features/daily-stats/DatasetState";
import { DetailSheet } from "@/features/daily-stats/DetailSheet";
import { FreshnessLabel } from "@/features/daily-stats/FreshnessLabel";
import { LinkBar } from "@/features/daily-stats/LinkBar";
import { formatGameDate } from "@/features/daily-stats/player-detail-model";
import { ANALYTICS_VIEWS, type AnalyticsView } from "@/features/league/screens";
import { selectionPath, type Selection } from "@/features/league/selection";
import { useNow } from "@/features/league/useNow";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { AvailablePlayersCard } from "./AvailablePlayersCard";
import { CoverageLine, DayNotice, ReportMessage } from "./ReportCard";
import { dayNotes, NO_REPORT } from "./report-day-text";
import { ReportPlayerDetails } from "./ReportPlayerDetails";
import { ReportInfo } from "./ReportInfo";
import { TeamNightCard } from "./TeamNightCard";
import { useWeekReport } from "./useWeekReport";
import { liveGamesText } from "./week-report";
import { WeekDiffCard } from "./WeekDiffCard";

/** The player whose details are open, with the report they came from. */
interface Picked {
  readonly player: ReportedPlayer;
  readonly report: ReadyReport<PlayersReport>;
}

interface ViewProps {
  leagueKey: string;
  teamKey: string;
  onPickLeague: () => void;
}

/** Why there is no report now, in place of a view. */
function NoReport({ status }: { status: NoReportStatus }) {
  return <ReportMessage title={NO_REPORT[status].title}>{NO_REPORT[status].text}</ReportMessage>;
}

/** The two teams' cards for the last finished day. */
function LastNight({
  mine,
  theirs,
  onPick,
  onPickLeague,
}: {
  mine: ReadyReport<PlayersReport>;
  theirs: ReturnType<typeof usePlayersReport>;
  onPick: (picked: Picked) => void;
  onPickLeague: () => void;
}) {
  return (
    <>
      <CoverageLine
        covers={formatGameDate(mine.reportDate)}
        games="All games final"
        comparedWith="vs last 30 days"
      />
      {dayNotes(mine).map((note) => (
        <DayNotice key={note.tag} note={note} />
      ))}
      <TeamNightCard
        title="You"
        report={mine}
        testId="last-night-mine"
        onOpenPlayer={(player) => onPick({ player, report: mine })}
      />
      <DatasetState query={theirs} onPickLeague={onPickLeague}>
        {(report) =>
          report.status !== "ready" || report.team === null ? null : (
            <TeamNightCard
              title={report.team.teamName ?? "Your opponent"}
              report={report}
              testId="last-night-theirs"
              onOpenPlayer={(player) => onPick({ player, report })}
            />
          )
        }
      </DatasetState>
    </>
  );
}

/** "Daily recap": who stood out on the last finished day; a name opens the player's details. */
function DailyRecap({ leagueKey, teamKey, onPickLeague }: ViewProps) {
  const now = useNow();
  const isPhone = useBreakpoint() === "phone";
  const [picked, setPicked] = useState<Picked | null>(null);
  const mine = usePlayersReport(leagueKey, teamKey, "my_players");
  const theirs = usePlayersReport(leagueKey, teamKey, "opponent_players");
  return (
    <>
      <FreshnessLabel sources={[mine, theirs]} now={now} />
      <DatasetState query={mine} onPickLeague={onPickLeague}>
        {(report) =>
          report.status === "ready" ? (
            <LastNight
              mine={report}
              theirs={theirs}
              onPick={setPicked}
              onPickLeague={onPickLeague}
            />
          ) : (
            <NoReport status={report.status} />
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
    </>
  );
}

/** "Weekly outlook": where the week stands, then the available players. */
function WeeklyOutlook({ leagueKey, teamKey, onPickLeague }: ViewProps) {
  const now = useNow();
  const week = useWeekReport(leagueKey, teamKey);
  return (
    <>
      <FreshnessLabel sources={[week.actions]} now={now} />
      <DatasetState query={week.query} onPickLeague={onPickLeague}>
        {(report) =>
          report.status === "ready" ? (
            <>
              <CoverageLine covers="Week so far" games={liveGamesText(report.score)} />
              {report.outlook.diff === null || report.score.opponent === null ? (
                <DayNotice
                  note={{ tag: "No diff to show", text: "Your team has no matchup this week." }}
                />
              ) : (
                <WeekDiffCard
                  opponent={report.score.opponent.teamName}
                  diff={report.outlook.diff}
                  categories={report.categories}
                />
              )}
              <AvailablePlayersCard
                report={report}
                punts={week.punts}
                isRanking={week.actions.isPlaceholderData}
                savePunts={week.savePunts}
              />
            </>
          ) : (
            <NoReport status={report.status} />
          )
        }
      </DatasetState>
    </>
  );
}

const VIEW_LABELS: Readonly<Record<AnalyticsView, string>> = {
  daily: "Daily recap",
  weekly: "Weekly outlook",
};

interface AnalyticsScreenProps {
  selection: Selection;
  onPickLeague: () => void;
}

/** Analytics: the league's daily report, from the same rules as the agents' report. Only the view shown is read. */
export function AnalyticsScreen({ selection, onPickLeague }: AnalyticsScreenProps) {
  const { leagueKey, teamKey, analytics } = selection;
  const View = analytics === "daily" ? DailyRecap : WeeklyOutlook;
  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Analytics</h1>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <LinkBar
            label="Analytics view"
            testId="analytics-views"
            items={ANALYTICS_VIEWS.map((view) => ({
              key: view,
              label: VIEW_LABELS[view],
              href: selectionPath({ ...selection, analytics: view }),
              current: view === analytics,
            }))}
          />
        </div>
        <ReportInfo view={analytics} />
      </div>
      <View leagueKey={leagueKey} teamKey={teamKey} onPickLeague={onPickLeague} />
    </div>
  );
}
