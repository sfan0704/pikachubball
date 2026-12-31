import type { ReactNode } from "react";
import { UNAVAILABLE } from "@/features/league/categories";
import { inPlayText, type WeekReport } from "./week-report";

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
export function WeekLine({ report }: { report: WeekReport }) {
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
