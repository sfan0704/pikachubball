import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { PickerPopup } from "./PickerPopup";
import { gamesPlayed, type Score, type TeamRow } from "@shared/domain";

interface ScoreCardProps {
  me: TeamRow;
  opponent: TeamRow;
  /** Every other team, for the opponent picker. */
  others: readonly TeamRow[];
  /** Yahoo's opponent this week; null on a bye. */
  realOpponentKey: string | null;
  score: Score;
  onPickOpponent: (teamKey: string) => void;
}

/** One team's games played as "19/41", or "–" until Yahoo's week table carries the team's games. */
function GamesPlayedValue({ team }: { team: TeamRow }) {
  if (team.games === null) {
    return <b className="text-white">–</b>;
  }
  const { played, total } = gamesPlayed(team.games);
  return (
    <span>
      <b className="text-white">{played}</b>/{total}
    </span>
  );
}

/** The week's score so far: wins, losses and ties, plus categories still unknown. */
export function ScoreLine({ score }: { score: Score }) {
  const dash = <span className="px-[3px] text-lg text-[#9CA3AF]">–</span>;
  return (
    <div className="text-center">
      <p
        className="whitespace-nowrap text-[26px] font-extrabold tracking-[-0.5px] tabular-nums"
        data-testid="matchup-score"
      >
        {score.wins}
        {dash}
        {score.losses}
        {dash}
        {score.ties}
      </p>
      {!score.complete && <p className="text-[10px] text-[#C9CED6]">{score.unavailable} unknown</p>}
    </div>
  );
}

/** The teams to compare with, Yahoo's opponent first, then the rest in league order. */
function opponentOrder(others: readonly TeamRow[], realOpponentKey: string | null): TeamRow[] {
  return [
    ...others.filter((team) => team.teamKey === realOpponentKey),
    ...others.filter((team) => team.teamKey !== realOpponentKey),
  ];
}

/** The teams to pick from, the one shown outlined and Yahoo's opponent tagged. */
function OpponentList({
  opponent,
  others,
  realOpponentKey,
  onPick,
}: Pick<ScoreCardProps, "opponent" | "others" | "realOpponentKey"> & {
  onPick: (teamKey: string) => void;
}) {
  return (
    <ul className="flex flex-col gap-0.5 p-0.5">
      {opponentOrder(others, realOpponentKey).map((team) => (
        <li key={team.teamKey}>
          <button
            type="button"
            aria-current={team.teamKey === opponent.teamKey ? "true" : undefined}
            onClick={() => onPick(team.teamKey)}
            className={cn(
              "flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-sm font-semibold text-[#111827] dark:text-foreground",
              team.teamKey === opponent.teamKey
                ? "outline outline-2 -outline-offset-2 outline-[#111827] dark:outline-foreground"
                : "hover:bg-[#F3F4F6] dark:hover:bg-muted"
            )}
          >
            <span className="truncate">{team.teamName}</span>
            {team.teamKey === realOpponentKey && (
              <span className="shrink-0 rounded-md bg-[#E5E7EB] px-1.5 py-0.5 text-[11px] font-semibold text-[#374151] dark:bg-muted dark:text-muted-foreground">
                Your matchup
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The opponent as a control, "vs Team 3", opening a list with Yahoo's opponent first; a note when it isn't them. */
function OpponentPicker({
  opponent,
  others,
  realOpponentKey,
  onPickOpponent,
}: Pick<ScoreCardProps, "opponent" | "others" | "realOpponentKey" | "onPickOpponent">) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative min-w-0 text-right">
      <PickerPopup
        open={open}
        onOpenChange={setOpen}
        title="Compare with"
        align="right-0"
        testId="opponent-picker"
        trigger={
          <button
            type="button"
            aria-label={`vs ${opponent.teamName}. Pick another team`}
            className="ml-auto flex min-h-8 max-w-full items-center gap-1 rounded-[10px] border border-[#4B5563] bg-[#262A31] px-2 text-[13px] font-bold text-white hover:border-[#9CA3AF] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
            data-testid="opponent-button"
          >
            <span className="text-[11px] font-medium text-[#C9CED6]">vs</span>{" "}
            <span className="truncate">{opponent.teamName}</span>
            <ChevronDown className="size-4 shrink-0 text-[#C9CED6]" aria-hidden />
          </button>
        }
      >
        <OpponentList
          opponent={opponent}
          others={others}
          realOpponentKey={realOpponentKey}
          onPick={(teamKey) => {
            onPickOpponent(teamKey);
            setOpen(false);
          }}
        />
      </PickerPopup>
      {opponent.teamKey !== realOpponentKey && (
        <p className="pt-0.5 text-[11px] text-[#C9CED6]" data-testid="not-your-matchup">
          Not your matchup
        </p>
      )}
    </div>
  );
}

/** Each team's games played this week, as Yahoo shows them, with an ⓘ that explains the numbers. */
function GamesPlayedLine({ me, opponent }: { me: TeamRow; opponent: TeamRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[#374151] pt-1.5 text-[11px] text-[#E5E7EB]"
        data-testid="games-played"
      >
        <span>Games played</span>
        <span>
          You <GamesPlayedValue team={me} />
        </span>
        <span className="flex min-w-0 max-w-[45%] gap-1">
          <span className="truncate">{opponent.teamName}</span>
          <GamesPlayedValue team={opponent} />
        </span>
        <button
          type="button"
          aria-label="What games played means"
          aria-expanded={open}
          aria-controls="games-played-info"
          onClick={() => setOpen((value) => !value)}
          className="ml-auto size-6 shrink-0 rounded-full border border-[#6B7280] text-[11px] font-bold text-[#E5E7EB] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
        >
          i
        </button>
      </div>
      {open && (
        <p
          id="games-played-info"
          className="rounded-[10px] bg-[#262A31] p-2 text-[11px] leading-[1.45] text-[#E5E7EB]"
          data-testid="games-played-info"
        >
          <b className="text-white">Games played</b> shows games already played (or under way) / all
          games this week for each team, as Yahoo shows it. Only players in a starting slot count.
        </p>
      )}
    </>
  );
}

/**
 * The dark score card: my team, the week's score against the chosen team and
 * the opponent picker, then each team's games played.
 */
export function ScoreCard({ me, opponent, ...rest }: ScoreCardProps) {
  return (
    <div
      className="flex flex-col gap-1.5 rounded-2xl bg-[#15181D] px-3 py-2.5 text-white"
      data-testid="matchup-header"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <p className="truncate text-[13px] font-bold">{me.teamName}</p>
        <ScoreLine score={rest.score} />
        <OpponentPicker opponent={opponent} {...rest} />
      </div>
      <GamesPlayedLine me={me} opponent={opponent} />
    </div>
  );
}

/** The score card's place while the week's table loads, so the sticky block keeps its height. */
export function ScoreCardLoading() {
  return (
    <div
      className="h-[86px] animate-pulse rounded-2xl bg-[#15181D]"
      role="status"
      aria-label="Loading"
    />
  );
}
