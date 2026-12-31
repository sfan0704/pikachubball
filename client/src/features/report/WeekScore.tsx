import { ScoreLine } from "@/features/daily-stats/ScoreCard";
import { UNAVAILABLE } from "@/features/league/categories";
import type { WeekReport } from "./week-report";

/** Both teams' number around what it counts. */
function ScoreFact({ label, mine, theirs }: { label: string; mine: string; theirs: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-3 text-xs">
      <b className="text-white">{mine}</b>
      <span className="text-center text-[0.6875rem] text-[#C9CED6]">{label}</span>
      <b className="text-right text-white">{theirs}</b>
    </div>
  );
}

const numberText = (value: number | null | undefined) =>
  value === null || value === undefined ? UNAVAILABLE : String(value);

/** The dark score card: both teams, the week's score, and the games and adds each has left. */
export function WeekScore({ report }: { report: WeekReport }) {
  const { team, opponent, matchup } = report.score;
  const { mine, theirs } = report.addsLeft;
  if (opponent === null) {
    return null;
  }
  return (
    <section
      aria-label="Score"
      className="flex flex-col gap-2 rounded-2xl bg-[#15181D] px-3.5 py-3 text-white"
      data-testid="report-score"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <p className="truncate text-[13px] font-bold">{team.teamName}</p>
        {matchup === null ? <span /> : <ScoreLine score={matchup.score} />}
        <p className="truncate text-right text-[13px] font-bold">{opponent.teamName}</p>
      </div>
      <div className="flex flex-col gap-1 border-t border-[#374151] pt-2">
        <ScoreFact
          label="Games left"
          mine={numberText(team.games?.left)}
          theirs={numberText(opponent.games?.left)}
        />
        <ScoreFact
          label="Adds left this week"
          mine={numberText(mine.thisWeek.value?.left)}
          theirs={numberText(theirs?.thisWeek.value?.left)}
        />
      </div>
    </section>
  );
}
