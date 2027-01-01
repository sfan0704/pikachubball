import { useState, type ReactNode } from "react";
import type { Pickup, WeekPickup } from "@shared/api/daily-report";
import { MINUTES_STAT_ID, type LeagueCategory } from "@shared/domain";
import { DetailSheet } from "@/features/daily-stats/DetailSheet";
import { InjuryTag } from "@/features/daily-stats/InjuryTag";
import { weekdayOf } from "@/features/daily-stats/players-model";
import { UNAVAILABLE } from "@/features/league/categories";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { cn } from "@/lib/utils";
import { DayChips, DayKey, MOST_DAYS } from "./DayChips";
import { NameCell, PlayerName } from "./NameCell";
import { PickupDetails } from "./PickupDetails";
import { categoryColumns, type ReportColumn } from "./report-columns";
import { ShadeCell, STACKED, StackedCell } from "./ShadeCell";
import { StatTable, type StatRow } from "./StatTable";
import { chanceText, shortWinsText, tighterLimit } from "./streaming-text";
import type { WeekReport } from "./week-report";

/** How many players show before "Show all". */
const FIRST_ROWS = 8;

/** Rest of season has no days to show; a tag and the waiver day still matter there. */
function SeasonDetail({ player }: { player: Pickup }) {
  const { injury, owner, playerKey } = player;
  if (injury === null && owner.kind === "freeAgent") {
    return null;
  }
  return (
    <span className="flex items-center gap-1 text-[0.6875rem] font-normal text-muted-foreground md:ml-auto md:mr-3">
      {injury !== null && <InjuryTag player={{ playerKey, injuryToday: injury }} compact />}
      {owner.kind === "waivers" && `clears ${weekdayOf(owner.clearsOn)}`}
    </span>
  );
}

/** As light as readable text may be. */
const FADED = "text-[#6B7280] dark:text-[#9CA3AF]";

/** "2.2", ".47", "30": an average as the narrow columns print it. */
function averageText(
  value: number | null,
  { statId, kind }: Pick<ReportColumn, "statId" | "kind">
) {
  if (value === null) {
    return UNAVAILABLE;
  }
  if (kind === "percentage") {
    return value.toFixed(2).replace(/^0/, "");
  }
  return value.toFixed(kind === "ratio" ? 2 : statId === MINUTES_STAT_ID ? 0 : 1);
}

/** The name and first position; a button when there is more to open. */
function PickupName({ player, onOpen }: { player: Pickup; onOpen?: () => void }) {
  const name = <PlayerName name={player.name} />;
  return (
    <>
      {onOpen === undefined ? (
        name
      ) : (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onOpen}
          className="rounded-sm text-left font-semibold hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {name}
        </button>
      )}{" "}
      <span className="text-[0.6875rem] font-normal text-muted-foreground">
        {player.eligiblePositions[0]}
      </span>
    </>
  );
}

/** A player's season averages, faded where punted. */
function averageCells(
  { averages }: Pickup,
  columns: readonly ReportColumn[],
  punts: readonly string[]
): Pick<StatRow, "cells" | "marked"> {
  const isPunted = ({ statId }: ReportColumn) => punts.includes(statId);
  return {
    cells: columns.map((column) => (
      <ShadeCell key={column.statId} className={cn(isPunted(column) && FADED)}>
        {averageText(averages[column.statId]?.value ?? null, column)}
      </ShadeCell>
    )),
    marked: columns.map((column) => !isPunted(column)),
  };
}

interface PlayersTableProps {
  columns: readonly ReportColumn[];
  punts: readonly string[];
  rows: readonly StatRow[];
  lead?: Parameters<typeof StatTable>[0]["lead"];
  /** What the marks in the rows mean. */
  notes?: ReactNode;
}

/** The first few rows until the user asks for all of them. */
function PlayersTable({ columns, punts, rows, lead, notes }: PlayersTableProps) {
  const [all, setAll] = useState(false);
  return (
    <>
      <StatTable
        label="Available players, season averages"
        corner="Season averages"
        columns={columns}
        attempts
        struck={punts}
        lead={lead}
        groups={[{ key: "players", rows: all ? rows : rows.slice(0, FIRST_ROWS) }]}
        testId="available-players"
      />
      {notes}
      {!all && rows.length > FIRST_ROWS && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="min-h-10 rounded-[10px] border border-input bg-card text-xs font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          Show all {rows.length}
        </button>
      )}
    </>
  );
}

/** The categories' columns without attempts, which these averages don't show. */
function averageColumns(categories: readonly LeagueCategory[]): ReportColumn[] {
  return categoryColumns(categories).map((column) => ({ ...column, attempts: null }));
}

/** A row per player available for the rest of the season. */
export function SeasonPlayersTable({
  players,
  categories,
  punts,
}: {
  players: readonly Pickup[];
  categories: readonly LeagueCategory[];
  punts: readonly string[];
}) {
  const columns = averageColumns(categories);
  const rows = players.map((player) => ({
    key: player.playerKey,
    name: (
      <NameCell name={<PickupName player={player} />} detail={<SeasonDetail player={player} />} />
    ),
    ...averageCells(player, columns, punts),
  }));
  return <PlayersTable columns={columns} punts={punts} rows={rows} />;
}

/** Category wins added: the whole plan's over the player's own. */
const WINS: ReportColumn = {
  statId: "wins",
  label: "WINS",
  attempts: { statId: "ownWins", label: "OWN" },
  kind: "count",
  higherWins: true,
};

function WinsCell({ plan }: { plan: NonNullable<WeekPickup["plan"]> }) {
  return (
    <StackedCell>
      <ShadeCell className={cn(STACKED, "text-[0.8125rem] font-bold")}>
        {shortWinsText(plan.winsAdded)}
      </ShadeCell>
      <ShadeCell className={cn(STACKED, "text-[0.6875rem] text-muted-foreground")}>
        {shortWinsText(plan.ownWinsAdded)}
      </ShadeCell>
    </StackedCell>
  );
}

/** Each category's chance as it stands, under its heading; a punt's isn't shown. */
function chanceRow(
  chances: NonNullable<WeekReport["categoryChances"]>,
  punts: readonly string[]
): NonNullable<PlayersTableProps["lead"]> {
  return {
    name: "Chance now",
    values: Object.fromEntries(
      Object.entries(chances).map(([statId, { chance, settled }]) => [
        statId,
        punts.includes(statId) ? "–" : chanceText(chance, settled),
      ])
    ),
  };
}

interface WeekRowOptions {
  columns: readonly ReportColumn[];
  punts: readonly string[];
  /** The days left this week. */
  dates: readonly string[];
  onOpen: (player: WeekPickup) => void;
}

/** A player's row, which starts with their wins and opens when the week has a plan for them. */
function weekRow(player: WeekPickup, { columns, punts, dates, onOpen }: WeekRowOptions): StatRow {
  const { plan } = player;
  const { cells, marked } = averageCells(player, columns, punts);
  const open = plan === null ? undefined : () => onOpen(player);
  return {
    key: player.playerKey,
    name: (
      <NameCell
        name={<PickupName player={player} onOpen={open} />}
        detail={<DayChips player={player} dates={dates} />}
      />
    ),
    cells: plan === null ? cells : [<WinsCell key="wins" plan={plan} />, ...cells],
    marked: plan === null ? marked : [false, ...marked],
  };
}

/** A row per player available this week. Under a streaming order each opens to what they would change. */
export function WeekPlayersTable({
  report,
  punts,
}: {
  report: WeekReport;
  punts: readonly string[];
}) {
  const [picked, setPicked] = useState<WeekPickup | null>(null);
  const isPhone = useBreakpoint() === "phone";
  const { categories, categoryChances, addsLeft, availableThisWeek, openLineupSlots } = report;
  const isStreaming = availableThisWeek.order.kind === "streaming" && categoryChances !== null;
  const dates = (openLineupSlots.days ?? []).map(({ date }) => date);
  const columns = averageColumns(categories);
  const rows = availableThisWeek.players.map((player) =>
    weekRow(player, { columns, punts, dates, onOpen: setPicked })
  );
  return (
    <>
      <PlayersTable
        columns={isStreaming ? [WINS, ...columns] : columns}
        punts={punts}
        rows={rows}
        lead={isStreaming ? chanceRow(categoryChances, punts) : undefined}
        notes={isStreaming && <WeekNotes isLongWeek={dates.length > MOST_DAYS} />}
      />
      {isStreaming && (
        <DetailSheet
          open={picked !== null}
          side={isPhone ? "bottom" : "right"}
          testId="pickup-detail"
          onClose={() => setPicked(null)}
        >
          {picked !== null && picked.plan !== null && (
            <PickupDetails
              player={picked}
              plan={picked.plan}
              categories={categories.filter(({ statId }) => !punts.includes(statId))}
              chances={categoryChances}
              addsLeft={tighterLimit(addsLeft.mine)}
              isLongWeek={dates.length > MOST_DAYS}
            />
          )}
        </DetailSheet>
      )}
    </>
  );
}

/** What the day marks mean, and what the wins leave out. */
function WeekNotes({ isLongWeek }: { isLongWeek: boolean }) {
  return (
    <div className="space-y-1 text-[0.6875rem] leading-normal text-muted-foreground">
      {!isLongWeek && <DayKey />}
      <p>Wins don&apos;t subtract what you lose by dropping someone.</p>
    </div>
  );
}
