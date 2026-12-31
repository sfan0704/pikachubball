import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { PlayersReport, ReadyReport, ReportedPlayer } from "@shared/api/daily-report";
import type { Shade } from "@shared/domain";
import { cardButtonName, shortName } from "@/features/daily-stats/matchup-board";
import { UNAVAILABLE } from "@/features/league/categories";
import { teamNight, type NotedPlayer } from "./last-night";
import { NameCell } from "./NameCell";
import type { GameCause } from "./player-findings";
import { differenceText, gameColumns, type ReportColumn } from "./report-columns";
import { ReportCard, ReportHeading } from "./ReportCard";
import { ShadeCell, STACKED, StackedCell, type Tone } from "./ShadeCell";
import { StatTable, type StatRow } from "./StatTable";

type Compared = NotedPlayer["night"]["stats"][string];

const UNUSUAL: Readonly<Record<Shade, string>> = { 0: "normal", 1: "unusual", 2: "very unusual" };

/** A stat Yahoo didn't give: not the same as a normal one. */
const UNKNOWN: Compared = { difference: null, shade: 0 };

function toneOf(difference: number | null, { higherWins }: ReportColumn): Tone {
  return (difference ?? 0) > 0 === higherWins ? "good" : "bad";
}

function spokenShade(shade: Shade, tone: Tone): string {
  return tone === "neutral" ? UNUSUAL[shade] : `${UNUSUAL[shade]}, ${tone}`;
}

/** The dot of a normal night. */
function NormalCell() {
  return (
    <ShadeCell className="text-muted-foreground">
      <span aria-hidden>·</span>
      <span className="sr-only">normal</span>
    </ShadeCell>
  );
}

function DifferenceCell({
  stat,
  tone,
  children,
  stacked = false,
}: {
  stat: Compared;
  tone: Tone;
  children: ReactNode;
  stacked?: boolean;
}) {
  return (
    <ShadeCell
      shade={stat.shade}
      tone={tone}
      spoken={spokenShade(stat.shade, tone)}
      className={stacked ? STACKED : undefined}
    >
      {children}
    </ShadeCell>
  );
}

/** One stat of the game against the player's average; a percentage with its attempts when either is unusual. */
function NightCell({ night, column }: { night: NotedPlayer["night"]; column: ReportColumn }) {
  const stat = night.stats[column.statId] ?? UNKNOWN;
  const tone = toneOf(stat.difference, column);
  if (column.attempts === null) {
    if (stat.difference === null) {
      return <ShadeCell>{UNAVAILABLE}</ShadeCell>;
    }
    return stat.shade === 0 ? (
      <NormalCell />
    ) : (
      <DifferenceCell stat={stat} tone={tone}>
        {differenceText(stat.difference, column)}
      </DifferenceCell>
    );
  }
  const attempts = night.stats[column.attempts.statId] ?? UNKNOWN;
  if (attempts.difference === null) {
    return <ShadeCell>{UNAVAILABLE}</ShadeCell>;
  }
  if (stat.shade === 0 && attempts.shade === 0) {
    return <NormalCell />;
  }
  return (
    <StackedCell>
      <DifferenceCell stat={stat} tone={tone} stacked>
        {differenceText(stat.difference, column)}
      </DifferenceCell>
      <DifferenceCell stat={attempts} tone="neutral" stacked>
        {differenceText(attempts.difference, { kind: "count" })}
        <span className="sr-only"> attempts</span>
      </DifferenceCell>
    </StackedCell>
  );
}

function CauseLabel({ cause: { text, direction } }: { cause: GameCause }) {
  const Arrow = direction === "up" ? ArrowUp : ArrowDown;
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
      {text}
      {direction !== null && (
        <>
          <Arrow className="size-3" aria-hidden />
          <span className="sr-only">{direction}</span>
        </>
      )}
    </span>
  );
}

function nightRow(
  { player, night, causes }: NotedPlayer,
  columns: readonly ReportColumn[],
  onOpen: (player: ReportedPlayer) => void
): StatRow {
  const isMarked = ({ statId, attempts }: ReportColumn) =>
    [statId, attempts?.statId].some((id) => id !== undefined && night.stats[id]?.shade > 0);
  return {
    key: player.playerKey,
    name: (
      <NameCell
        name={
          <button
            type="button"
            aria-label={cardButtonName(player.name)}
            onClick={() => onOpen(player)}
            className="min-h-6 max-w-full truncate rounded-sm text-left font-semibold hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {shortName(player.name)}
          </button>
        }
        detail={
          causes.length > 0 && (
            <span className="text-[0.6875rem] font-normal text-muted-foreground md:text-xs">
              {/* One reason fits; the player's details list them all. */}
              <CauseLabel cause={causes[0]} />
            </span>
          )
        }
      />
    ),
    cells: columns.map((column) => <NightCell key={column.statId} night={night} column={column} />),
    marked: columns.map(isMarked),
  };
}

interface TeamNightCardProps {
  title: string;
  /** The day and what it is compared with, on the first card only. */
  detail?: string;
  report: ReadyReport<PlayersReport>;
  testId: string;
  onOpenPlayer: (player: ReportedPlayer) => void;
}

/** One team's last finished day: who stood out against their last 30 days, stat by stat. */
export function TeamNightCard({ title, detail, report, testId, onOpenPlayer }: TeamNightCardProps) {
  const { noted, rest } = teamNight(report);
  const columns = gameColumns(report.categories);
  return (
    <ReportCard label={title} className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <ReportHeading>{title}</ReportHeading>
        {detail !== undefined && (
          <span className="shrink-0 text-[0.6875rem] text-muted-foreground">{detail}</span>
        )}
      </div>
      {noted.length > 0 ? (
        <StatTable
          label={`${title}: unusual games`}
          columns={columns}
          attempts
          groups={[
            { key: "players", rows: noted.map((entry) => nightRow(entry, columns, onOpenPlayer)) },
          ]}
          testId={testId}
        />
      ) : (
        <p className="text-[0.8125rem]" data-testid={testId}>
          {report.players.length === 0 ? "Nobody played." : "Nobody stood out."}
        </p>
      )}
      {rest.map((line) => (
        <p key={line} className="text-[0.6875rem] leading-normal text-muted-foreground">
          {line}
        </p>
      ))}
    </ReportCard>
  );
}
