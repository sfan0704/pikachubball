import type { ReactNode } from "react";
import type { ReportedPlayer } from "@shared/api/daily-report";
import { UNAVAILABLE } from "@/features/league/categories";
import { PickupsCard } from "./PickupsCard";
import type { PuntsSave } from "./PuntsPicker";
import { inPlayText, type WeekReport } from "./week-report";
import { WeighCard } from "./WeighCard";

/** "19 games left (Team 8: 16)". */
function Left({
  count,
  theirs,
  children,
}: {
  count: number | null | undefined;
  theirs: string;
  children: ReactNode;
}) {
  return (
    <span className="whitespace-nowrap">
      <b className="font-semibold">{count ?? UNAVAILABLE}</b> {children}{" "}
      <span className="text-muted-foreground">({theirs})</span>
    </span>
  );
}

/** Where the week stands: what can still change, and the games and adds left to change it. */
function WeekLine({ report }: { report: WeekReport }) {
  const { categories, categoriesInPlay, score, addsLeft } = report;
  const { team, opponent } = score;
  if (opponent === null) {
    return <p className="text-[0.8125rem]">Your team has no matchup this week.</p>;
  }
  const versus = (count: number | null | undefined) =>
    `${opponent.teamName}: ${count ?? UNAVAILABLE}`;
  return (
    <p
      className="flex flex-wrap gap-x-4 gap-y-0.5 text-[0.8125rem] leading-normal"
      data-testid="week-line"
    >
      {categoriesInPlay !== null && <span>{inPlayText(categoriesInPlay, categories)}</span>}
      <Left count={team.games?.left} theirs={versus(opponent.games?.left)}>
        games left
      </Left>
      <Left
        count={addsLeft.mine.thisWeek.value?.left}
        theirs={versus(addsLeft.theirs?.thisWeek.value?.left)}
      >
        adds left
      </Left>
    </p>
  );
}

interface TodayProps {
  report: WeekReport;
  /** True while the rankings and drop checks for newly chosen punts load. */
  isRanking: boolean;
  /** The user's players on the last finished day, whose trends are weighed. */
  players: readonly ReportedPlayer[];
  /** The punts the user saved; null until they choose. */
  punts: readonly string[] | null;
  savePunts: PuntsSave;
  onOpenPlayer: (playerKey: string) => void;
}

/** "What to do today": where the week stands, who to weigh, and who to pick up. Two columns from lg. */
export function Today({ report, isRanking, players, punts, savePunts, onOpenPlayer }: TodayProps) {
  const drops = punts === null ? null : isRanking ? "loading" : report.dropSignals;
  return (
    <div className="flex flex-col gap-3">
      <WeekLine report={report} />
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)] lg:items-start">
        <WeighCard players={players} drops={drops} onOpenPlayer={onOpenPlayer} />
        <PickupsCard
          report={report}
          categories={report.categories}
          punts={punts}
          isRanking={isRanking}
          savePunts={savePunts}
        />
      </div>
    </div>
  );
}
