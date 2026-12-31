import type { Pickup } from "@shared/api/daily-report";
import type { LeagueCategory } from "@shared/domain";
import { InjuryTag } from "@/features/daily-stats/InjuryTag";
import { ownershipText, rosteredText, weekdayOf } from "@/features/daily-stats/players-model";
import { averageValueText, UNAVAILABLE } from "@/features/league/categories";
import { cn } from "@/lib/utils";
import { CategoryCells, ROW_COLUMNS } from "./CategoryCells";

/** The dates left this week, lit where the player's game fills an open slot. */
function FitStrip({ days, fits }: { days: readonly string[]; fits: readonly string[] }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span className="flex min-w-0 flex-wrap gap-0.5" data-testid="fit-strip">
        {days.map((date) => {
          const day = weekdayOf(date);
          return (
            <span
              key={date}
              className={cn(
                "flex size-[17px] items-center justify-center rounded-md text-[0.5625rem] font-bold",
                fits.includes(date)
                  ? "bg-foreground text-background"
                  : "bg-muted text-muted-foreground"
              )}
            >
              <span aria-hidden>{day.charAt(0)}</span>
              <span className="sr-only">{`${day}: ${fits.includes(date) ? "fits" : "doesn't fit"}`}</span>
            </span>
          );
        })}
      </span>
      <span className="whitespace-nowrap text-muted-foreground">{fits.length} fit</span>
    </span>
  );
}

interface PickupRowProps {
  player: Pickup;
  categories: readonly LeagueCategory[];
  punts: readonly string[];
  /** The dates left this week, for the strip; a hold has none. */
  days: readonly string[];
}

/** One ranked player: who, whether they are on waivers, the days they fit, and their season averages. */
export function PickupRow({ player, categories, punts, days }: PickupRowProps) {
  const clears = ownershipText(player.owner);
  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-[7px] rounded-2xl border bg-card px-3 py-2.5 md:gap-y-1.5 md:rounded-xl",
        ROW_COLUMNS,
        clears !== null &&
          "border-amber-300 bg-amber-50 dark:border-amber-400/50 dark:bg-amber-950/30"
      )}
      data-testid={`pickup-${player.playerKey}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className="text-xs font-bold text-muted-foreground">
          <span className="sr-only">Rank </span>
          {player.rank}
        </span>
        <span className="min-w-0 truncate text-[0.8125rem] font-semibold">{player.name}</span>
        <InjuryTag player={{ playerKey: player.playerKey, injuryToday: player.injury }} compact />
        <span className="whitespace-nowrap text-[0.6875rem] text-muted-foreground">
          {player.eligiblePositions.join(", ")} · {player.nbaTeam}
        </span>
        {clears !== null && (
          <span className="whitespace-nowrap rounded-md bg-amber-100 px-1.5 py-px text-[0.625rem] font-bold text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
            {clears}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[0.6875rem]">
        {player.openSlotGames && <FitStrip days={days} fits={player.openSlotGames.dates} />}
        <span className="whitespace-nowrap">
          <b className="font-semibold">{rosteredText(player.rosteredPercent)}</b> rostered
        </span>
      </div>
      <CategoryCells
        cells={categories.map((category) => {
          const value = player.averages[category.statId]?.value ?? null;
          return {
            category,
            text: value === null ? UNAVAILABLE : averageValueText(category, value),
            tone: null,
            punted: punts.includes(category.statId),
          };
        })}
      />
    </li>
  );
}
