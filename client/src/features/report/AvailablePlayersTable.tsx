import { useState } from "react";
import type { Pickup } from "@shared/api/daily-report";
import { MINUTES_STAT_ID, type LeagueCategory } from "@shared/domain";
import { InjuryTag } from "@/features/daily-stats/InjuryTag";
import { weekdayOf } from "@/features/daily-stats/players-model";
import { UNAVAILABLE } from "@/features/league/categories";
import { cn } from "@/lib/utils";
import { NameCell, PlayerName } from "./NameCell";
import { countText } from "./report-text";
import { categoryColumns, type ReportColumn } from "./report-columns";
import { ShadeCell } from "./ShadeCell";
import { StatTable, type StatRow } from "./StatTable";
import { playerDays, playerDaysText, type PlayerDay } from "./week-report";

/** How many players show before "Show all". */
const FIRST_ROWS = 8;

/** More days than this don't fit beside a name, as in a two-week matchup. */
const MOST_DAYS = 7;

const DAY_CLASS: Readonly<Record<PlayerDay["kind"], string>> = {
  fits: "bg-foreground text-background",
  clears: "bg-[#FDE68A] text-[#78350F]",
  none: "bg-muted text-muted-foreground",
};

/** The days left, lit where the player fits an open slot. */
function DayChips({ player, dates }: { player: Pickup; dates: readonly string[] }) {
  return (
    <span className="mt-0.5 flex gap-0.5 md:ml-auto md:mr-3 md:mt-0">
      <span className="sr-only">{playerDaysText(player)}</span>
      {dates.length > MOST_DAYS ? (
        <span aria-hidden className="text-[0.6875rem] font-normal text-muted-foreground">
          {countText(player.openSlotGames?.dates.length ?? 0, "game fits", "games fit")}
        </span>
      ) : (
        playerDays(player, dates).map(({ date, kind }) => (
          <span
            key={date}
            aria-hidden
            className={cn(
              "flex size-[13px] items-center justify-center rounded text-[0.5rem] font-bold md:size-[15px] md:text-[0.5625rem]",
              DAY_CLASS[kind]
            )}
          >
            {weekdayOf(date)[0]}
          </span>
        ))
      )}
    </span>
  );
}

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

function PickupName({ player }: { player: Pickup }) {
  return (
    <>
      <PlayerName name={player.name} />{" "}
      <span className="text-[0.6875rem] font-normal text-muted-foreground">
        {player.eligiblePositions[0]}
      </span>
    </>
  );
}

function playerRow(
  player: Pickup,
  columns: readonly ReportColumn[],
  { punts, dates }: Pick<AvailablePlayersTableProps, "punts" | "dates">
): StatRow {
  const isPunted = ({ statId }: ReportColumn) => punts.includes(statId);
  return {
    key: player.playerKey,
    name: (
      <NameCell
        name={<PickupName player={player} />}
        detail={
          dates === null ? (
            <SeasonDetail player={player} />
          ) : (
            <DayChips player={player} dates={dates} />
          )
        }
      />
    ),
    cells: columns.map((column) => (
      <ShadeCell key={column.statId} className={cn(isPunted(column) && FADED)}>
        {averageText(player.averages[column.statId]?.value ?? null, column)}
      </ShadeCell>
    )),
    marked: columns.map((column) => !isPunted(column)),
  };
}

interface AvailablePlayersTableProps {
  players: readonly Pickup[];
  categories: readonly LeagueCategory[];
  punts: readonly string[];
  /** The days left this week; null for the rest of the season. */
  dates: readonly string[] | null;
}

/** A row per available player with their season averages, the first few until the user asks for all of them. */
export function AvailablePlayersTable({
  players,
  categories,
  punts,
  dates,
}: AvailablePlayersTableProps) {
  const [all, setAll] = useState(false);
  const columns = categoryColumns(categories);
  return (
    <>
      <StatTable
        label="Available players, season averages"
        corner="Season averages"
        columns={columns}
        struck={punts}
        groups={[
          {
            key: "players",
            rows: players
              .slice(0, all ? players.length : FIRST_ROWS)
              .map((player) => playerRow(player, columns, { punts, dates })),
          },
        ]}
        testId="available-players"
      />
      {!all && players.length > FIRST_ROWS && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="min-h-10 rounded-[10px] border border-input bg-card text-xs font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          Show all {players.length}
        </button>
      )}
    </>
  );
}
