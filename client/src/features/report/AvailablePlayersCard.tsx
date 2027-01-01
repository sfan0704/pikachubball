import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { WeekOrder } from "@shared/api/daily-report";
import type { LeagueCategory } from "@shared/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { weekdayOf } from "@/features/daily-stats/players-model";
import { SegmentBar } from "@/features/daily-stats/PlayersFilters";
import { AddsLeft, AddsSummary } from "./AddsSummary";
import { SeasonPlayersTable, WeekPlayersTable } from "./AvailablePlayersTable";
import { puntNames, PuntsPicker, type PuntsSave } from "./PuntsPicker";
import { NoteLine, ReportCard, ReportHeading } from "./ReportCard";
import { noOrderNote } from "./streaming-text";
import type { WeekReport } from "./week-report";

type Ranking = "week" | "season";

/** The user's open lineup slots on each date left this week. */
function OpenSlots({ days }: { days: NonNullable<WeekReport["openLineupSlots"]["days"]> }) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="open-slots">
      <span className="text-xs font-semibold">Open slots</span>
      <ul className="flex flex-wrap gap-1">
        {days.map(({ date, open }) => (
          <li
            key={date}
            className="flex w-[30px] flex-col items-center rounded-md bg-background py-[3px] leading-tight dark:bg-muted/40"
          >
            <span className="text-[0.5625rem] text-muted-foreground">{weekdayOf(date)}</span>
            <span className="text-xs font-semibold">{open}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RankedProps {
  report: WeekReport;
  punts: readonly string[];
  ranking: Ranking;
}

/** Above this week's list: what adds bring, or that the order has no matchup to go by. */
function OrderLine({ order }: { order: WeekOrder }) {
  if (order.kind === "streaming") {
    return <AddsSummary order={order} />;
  }
  return (
    <NoteLine
      note={{
        tag: "No matchup this week",
        text: "Players are sorted by what their games add, every category you don't punt counting the same.",
      }}
    />
  );
}

/** The players of one ranking, or why there are none, with a line on what couldn't be read. */
function RankedPlayers({ report, punts, ranking }: RankedProps) {
  const { pool, categories, availableThisWeek, availableThisSeason } = report;
  const isWeek = ranking === "week";
  const note = isWeek ? noOrderNote(report) : null;
  if (note !== null) {
    return <NoteLine note={note} />;
  }
  return (
    <>
      {!pool.complete && (
        <NoteLine
          note={{
            tag: "Not every player was read",
            text: "Yahoo stopped partway through the player list, so some players are missing.",
          }}
        />
      )}
      {isWeek ? (
        <>
          <OrderLine order={availableThisWeek.order} />
          <WeekPlayersTable report={report} punts={punts} />
        </>
      ) : availableThisSeason.players.length === 0 ? (
        <p className="text-xs leading-normal">No available player can be rated.</p>
      ) : (
        <SeasonPlayersTable
          players={availableThisSeason.players}
          categories={categories}
          punts={punts}
        />
      )}
    </>
  );
}

/** The bar that picks the ranking, beside the week's open slots and adds. */
function Controls({
  report,
  ranking,
  onChange,
}: {
  report: WeekReport;
  ranking: Ranking;
  onChange: (ranking: Ranking) => void;
}) {
  const { days } = report.openLineupSlots;
  const { order } = report.availableThisWeek;
  // The note in place of the list already says the adds couldn't be read.
  const unread = ranking === "week" && order.kind === "none" && order.reason === "limit-unreadable";
  return (
    <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:gap-x-4">
      <SegmentBar
        label="Sorted for"
        choices={[
          { value: "week", label: "This week" },
          { value: "season", label: "Rest of season" },
        ]}
        value={ranking}
        onChange={onChange}
        className="md:w-[17.5rem]"
      />
      {ranking === "week" && days !== null && <OpenSlots days={days} />}
      {!unread && <AddsLeft report={report} />}
    </div>
  );
}

interface AvailablePlayersCardProps {
  report: WeekReport;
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
        className="flex min-h-[34px] min-w-0 items-center gap-1 rounded-[10px] border border-input bg-card px-2.5 text-xs font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="punts-button"
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </div>
  );
}

/** What the card says until the user has chosen their punts. */
function ChoosePunts({ onChoose }: { onChoose: () => void }) {
  return (
    <>
      <p className="text-[0.8125rem] leading-normal">
        Players are sorted without the categories you punt.
      </p>
      <button
        type="button"
        onClick={onChoose}
        className="min-h-11 rounded-[10px] border-2 border-foreground bg-background text-[0.8125rem] font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        Choose your punts
      </button>
    </>
  );
}

/** "Available players": sorted for this week or for the season, without the categories the user punts. */
export function AvailablePlayersCard({
  report,
  punts,
  isRanking,
  savePunts,
}: AvailablePlayersCardProps) {
  const [ranking, setRanking] = useState<Ranking>("week");
  const [picking, setPicking] = useState(false);
  const { categories } = report;
  const openPicker = () => setPicking(true);
  let list: ReactNode;
  if (punts === null) {
    list = <ChoosePunts onChoose={openPicker} />;
  } else {
    list = (
      <>
        <Controls report={report} ranking={ranking} onChange={setRanking} />
        {isRanking ? (
          <div role="status" aria-label="Loading">
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <RankedPlayers report={report} punts={punts} ranking={ranking} />
        )}
      </>
    );
  }
  return (
    <ReportCard label="Available players" className="flex flex-col gap-2.5">
      <CardTop label={puntsLabel(punts, categories)} onPunts={openPicker} />
      {list}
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
