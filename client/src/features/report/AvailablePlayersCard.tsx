import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { LeagueCategory } from "@shared/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { weekdayOf } from "@/features/daily-stats/players-model";
import { SegmentBar } from "@/features/daily-stats/PlayersFilters";
import { UNAVAILABLE } from "@/features/league/categories";
import { AvailablePlayersTable } from "./AvailablePlayersTable";
import { puntNames, PuntsPicker, type PuntsSave } from "./PuntsPicker";
import { NoteLine, ReportCard, ReportHeading } from "./ReportCard";
import { slotsUnknown, type WeekReport } from "./week-report";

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

/** "2 adds left (Team 8: 4)"; "—" when Yahoo or the league's rules don't say. */
function AddsLeft({ report: { addsLeft, score } }: { report: WeekReport }) {
  const { mine, theirs } = addsLeft;
  return (
    <p className="text-xs md:ml-auto" data-testid="adds-left">
      <b className="font-bold">{mine.thisWeek.value?.left ?? UNAVAILABLE}</b> adds left
      {theirs !== null && score.opponent !== null && (
        <span className="text-muted-foreground">
          {" "}
          ({score.opponent.teamName}: {theirs.thisWeek.value?.left ?? UNAVAILABLE})
        </span>
      )}
    </p>
  );
}

interface RankedProps {
  report: WeekReport;
  punts: readonly string[];
  ranking: Ranking;
}

/** The players of one ranking, with a line on what couldn't be read. */
function RankedPlayers({ report, punts, ranking }: RankedProps) {
  const { pool, openLineupSlots, categories, outlook } = report;
  const isWeek = ranking === "week";
  const { players } = isWeek ? report.availableThisWeek : report.availableThisSeason;
  if (isWeek && slotsUnknown(report)) {
    return (
      <NoteLine
        note={{
          tag: "Open slots not checked",
          text: "The NBA schedule or a lineup slot is missing for this week, so this list is empty. Rest of season still works.",
        }}
      />
    );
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
      {players.length === 0 ? (
        <p className="text-xs leading-normal">
          {isWeek
            ? "No available player has a game that fits your open slots."
            : "No available player can be rated."}
        </p>
      ) : (
        <AvailablePlayersTable
          key={ranking}
          players={players}
          last30={outlook.last30}
          categories={categories}
          punts={punts}
          dates={isWeek ? (openLineupSlots.days ?? []).map(({ date }) => date) : null}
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
      <AddsLeft report={report} />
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
        className="flex min-h-[34px] min-w-0 items-center gap-1 rounded-[10px] border border-input bg-background px-2.5 text-xs font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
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
