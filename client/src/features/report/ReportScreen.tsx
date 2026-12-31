import { useState, type ComponentProps, type ReactNode } from "react";
import type { NoReportStatus, PlayersReport, ReadyReport } from "@shared/api/daily-report";
import { useActionsReport, usePlayersReport } from "@/api/daily-report-hooks";
import { DatasetState, type DatasetQuery } from "@/features/daily-stats/DatasetState";
import { DetailSheet } from "@/features/daily-stats/DetailSheet";
import { FreshnessLabel } from "@/features/daily-stats/FreshnessLabel";
import { LinkBar } from "@/features/daily-stats/LinkBar";
import { REPORT_VIEWS, type ReportView } from "@/features/league/screens";
import { selectionPath, type Selection } from "@/features/league/selection";
import { useNow } from "@/features/league/useNow";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { PlayersReportView } from "./PlayersReportView";
import { usePunts } from "./punts";
import { ReportMessage } from "./ReportCard";
import { NO_REPORT } from "./report-day-text";
import { ReportPlayerDetails } from "./ReportPlayerDetails";
import { WeekReportView } from "./WeekReportView";

const VIEW_LABELS: Readonly<Record<ReportView, string>> = {
  week: "This week",
  players: "My players",
  opponent: "Opponent",
};

interface ReportScreenProps {
  selection: Selection;
  onSelect: (change: Partial<Selection>) => void;
  onPickLeague: () => void;
}

/** Which part of the report shows; each is a URL. */
function ViewBar({ selection }: { selection: Selection }) {
  return (
    <div className="lg:w-[25rem]">
      <LinkBar
        label="Report section"
        testId="report-views"
        items={REPORT_VIEWS.map((view) => ({
          key: view,
          label: VIEW_LABELS[view],
          href: selectionPath({ ...selection, report: view }),
          current: view === selection.report,
        }))}
      />
    </div>
  );
}

/** One section under the section bar, or the message that replaces both when the league has no report now. */
function Section<Report extends { readonly status: NoReportStatus | "ready" }>({
  query,
  bar,
  onPickLeague,
  children,
}: {
  query: DatasetQuery<Report>;
  bar: ReactNode;
  onPickLeague: () => void;
  children: (report: ReadyReport<Report>) => ReactNode;
}) {
  const status = query.data?.status ?? "ready";
  return (
    <>
      {status === "ready" && bar}
      <DatasetState query={query} onPickLeague={onPickLeague}>
        {(report) =>
          report.status === "ready" ? (
            children(report as ReadyReport<Report>)
          ) : (
            <ReportMessage title={NO_REPORT[report.status].title}>
              {NO_REPORT[report.status].text}
            </ReportMessage>
          )
        }
      </DatasetState>
    </>
  );
}

/** A team's players, or that there is no opponent to report on this week. */
function TeamReport(props: ComponentProps<typeof PlayersReportView>) {
  return props.report.team === null ? (
    <ReportMessage title="No opponent this week">
      Your team has no matchup this scoring week.
    </ReportMessage>
  ) : (
    <PlayersReportView {...props} />
  );
}

/** The picked player with what their details need; null before the report loads, or when they aren't in it. */
function pickedIn(report: PlayersReport | undefined, playerKey: string | null) {
  if (report?.status !== "ready") {
    return null;
  }
  const player = report.players.find((entry) => entry.playerKey === playerKey);
  return player === undefined
    ? null
    : { player, reportDate: report.reportDate, categories: report.categories };
}

/** Report: the league's daily report, one section at a time, from the same rules as the agents' report. */
export function ReportScreen({ selection, onSelect, onPickLeague }: ReportScreenProps) {
  const { leagueKey, teamKey, report: view } = selection;
  const now = useNow();
  const breakpoint = useBreakpoint();
  const punts = usePunts(leagueKey);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const isWeek = view === "week";
  const actions = useActionsReport(leagueKey, teamKey, punts.punts ?? [], isWeek);
  const section = view === "opponent" ? "opponent_players" : "my_players";
  const players = usePlayersReport(leagueKey, teamKey, section, true);
  const showPanel = breakpoint === "lg";
  const picked = showPanel ? null : pickedIn(players.data, pickedKey);
  const openFromWeek = (playerKey: string) => {
    setPickedKey(playerKey);
    // From lg the details are a panel beside My players, so the name goes there.
    if (showPanel) {
      onSelect({ report: "players" });
    }
  };
  const bar = <ViewBar selection={selection} />;
  return (
    <div className="flex flex-col gap-3.5">
      <FreshnessLabel sources={isWeek ? [actions, players] : [players]} now={now} />
      {isWeek ? (
        <Section query={actions} bar={bar} onPickLeague={onPickLeague}>
          {(report) => (
            <WeekReportView
              report={report}
              isRanking={actions.isPlaceholderData}
              players={players}
              punts={punts}
              onOpenPlayer={openFromWeek}
              onPickLeague={onPickLeague}
            />
          )}
        </Section>
      ) : (
        <Section query={players} bar={bar} onPickLeague={onPickLeague}>
          {(report) => (
            <TeamReport
              report={report}
              pickedKey={pickedKey}
              showPanel={showPanel}
              onOpenPlayer={setPickedKey}
            />
          )}
        </Section>
      )}
      <DetailSheet
        open={picked !== null}
        side={breakpoint === "phone" ? "bottom" : "right"}
        testId="report-player-detail"
        onClose={() => setPickedKey(null)}
      >
        {picked && <ReportPlayerDetails {...picked} />}
      </DetailSheet>
    </div>
  );
}
