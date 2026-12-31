import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { LeagueCategory } from "@shared/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { weekdayOf } from "@/features/daily-stats/players-model";
import { SegmentBar } from "@/features/daily-stats/PlayersFilters";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { CategoryHeader } from "./CategoryCells";
import { AvailablePlayerRow } from "./AvailablePlayerRow";
import { puntNames, PuntsPicker, type PuntsSave } from "./PuntsPicker";
import { NoteLine, ReportCard, ReportHeading } from "./ReportCard";
import { poolText, slotsUnknown, type WeekReport } from "./week-report";

type Ranking = "stream" | "hold";

const RANKING_WHY: Readonly<Record<Ranking, string>> = {
  stream: "Sorted by the categories still in play, times the games that fit your open slots.",
  hold: "Sorted by season averages. Injured players are included.",
};

/** How many players show before "Show all": fewer on a phone. */
const FIRST_ROWS = { phone: 5, wide: 8 } as const;

/** The user's open lineup slots on each date left this week. */
function OpenSlots({ days }: { days: NonNullable<WeekReport["openLineupSlots"]["days"]> }) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="open-slots">
      <span className="text-xs font-semibold">Your open slots</span>
      <ul className="flex flex-wrap gap-1">
        {days.map(({ date, open }) => (
          <li
            key={date}
            className="flex min-w-[34px] flex-col items-center rounded-md bg-muted/60 py-[3px] dark:bg-muted/40"
          >
            <span className="text-[0.5625rem] font-bold text-muted-foreground">
              {weekdayOf(date)}
            </span>
            <span className="text-xs font-semibold">{open}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RankedProps {
  report: WeekReport;
  categories: readonly LeagueCategory[];
  punts: readonly string[];
  ranking: Ranking;
}

/** The ranking's rows, the first few until the user asks for all of them. */
function RankedRows({ report, categories, punts, ranking }: RankedProps) {
  const [all, setAll] = useState(false);
  const first = useBreakpoint() === "phone" ? FIRST_ROWS.phone : FIRST_ROWS.wide;
  const { players } = ranking === "stream" ? report.availableThisWeek : report.availableThisSeason;
  const days = (report.openLineupSlots.days ?? []).map(({ date }) => date);
  if (players.length === 0) {
    return (
      <p className="text-xs leading-normal">
        {ranking === "stream"
          ? "No available player has a game that fits your open slots."
          : "No available player can be rated."}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div>
        <CategoryHeader
          second={ranking === "stream" ? "Fits your open slots" : "Rostered"}
          categories={categories}
        />
        <ol className="flex flex-col gap-2" data-testid="available-players">
          {players.slice(0, all ? players.length : first).map((player) => (
            <AvailablePlayerRow
              key={player.playerKey}
              player={player}
              categories={categories}
              punts={punts}
              days={days}
            />
          ))}
        </ol>
      </div>
      {!all && players.length > first && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="min-h-10 rounded-[10px] border border-input bg-background text-xs font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          Show all {players.length}
        </button>
      )}
    </div>
  );
}

/** One ranking: how it ranks, the open slots a streamer fills, its players and who it left out. */
function RankingView(props: RankedProps) {
  const { report, ranking } = props;
  const { pool, openLineupSlots } = report;
  const isStream = ranking === "stream";
  const unranked = isStream && slotsUnknown(report);
  return (
    <>
      <p className="text-[0.6875rem] leading-normal text-muted-foreground">
        {RANKING_WHY[ranking]}
      </p>
      {isStream && openLineupSlots.days !== null && <OpenSlots days={openLineupSlots.days} />}
      {!pool.complete && (
        <NoteLine
          note={{
            tag: "Not every player was read",
            text: "Yahoo stopped partway through the player list, so some players are missing.",
          }}
        />
      )}
      {unranked ? (
        <NoteLine
          note={{
            tag: "Open slots not checked",
            text: "The NBA schedule or a lineup slot is missing for this week, so this list is empty. Rest of season still works.",
          }}
        />
      ) : (
        <>
          <RankedRows key={ranking} {...props} />
          <p className="text-xs leading-normal text-foreground/80" data-testid="report-pool">
            {poolText(
              pool.playersRead,
              isStream ? report.availableThisWeek : report.availableThisSeason
            )}
          </p>
        </>
      )}
    </>
  );
}

interface AvailablePlayersCardProps {
  report: WeekReport;
  categories: readonly LeagueCategory[];
  /** The user's punts; null until they choose. */
  punts: readonly string[] | null;
  /** True while the rankings for newly chosen punts load. */
  isRanking: boolean;
  savePunts: PuntsSave;
}

function puntsLabel(punts: readonly string[] | null, categories: readonly LeagueCategory[]) {
  if (punts === null) {
    return "Punts";
  }
  const names = puntNames(punts, categories);
  return names === "" ? "No punts" : `Punting ${names}`;
}

/** The card's heading and the button that says what is punted and changes it. */
function CardTop({ label, onPunts }: { label: string; onPunts: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <ReportHeading>Available players</ReportHeading>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onPunts}
        className="flex min-h-[34px] min-w-0 items-center gap-1 rounded-[10px] border border-input bg-background px-2.5 text-xs font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="punts-button"
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </div>
  );
}

/** "Available players": available players sorted for this week or for the season, without the categories the user punts. */
export function AvailablePlayersCard({
  report,
  categories,
  punts,
  isRanking,
  savePunts,
}: AvailablePlayersCardProps) {
  const [ranking, setRanking] = useState<Ranking>("stream");
  const [picking, setPicking] = useState(false);
  return (
    <ReportCard label="Available players" className="flex flex-col gap-3">
      <CardTop label={puntsLabel(punts, categories)} onPunts={() => setPicking(true)} />
      {punts === null ? (
        <>
          <p className="text-[0.8125rem] leading-normal">
            Players are sorted without the categories you punt.
          </p>
          <button
            type="button"
            onClick={() => setPicking(true)}
            className="min-h-11 rounded-[10px] border-2 border-foreground bg-background text-[0.8125rem] font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Choose your punts
          </button>
        </>
      ) : (
        <>
          <SegmentBar
            label="Sorted for"
            choices={[
              { value: "stream", label: "This week" },
              { value: "hold", label: "Rest of season" },
            ]}
            value={ranking}
            onChange={setRanking}
            className="md:w-60"
          />
          {isRanking ? (
            <div role="status" aria-label="Loading">
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <RankingView report={report} categories={categories} punts={punts} ranking={ranking} />
          )}
        </>
      )}
      <PuntsPicker
        open={picking}
        onOpenChange={setPicking}
        categories={categories}
        punts={punts}
        save={savePunts}
      />
    </ReportCard>
  );
}
