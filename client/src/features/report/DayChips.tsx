import type { WeekPickup } from "@shared/api/daily-report";
import { weekdayOf } from "@/features/daily-stats/players-model";
import { cn } from "@/lib/utils";
import { countText } from "./report-text";
import { playerDays, playerDaysText, type PlayerDay } from "./week-report";

/** More days than this don't fit beside a name, as in a two-week matchup. */
export const MOST_DAYS = 7;

/** How a day looks by what it is, in the list and in the keys that explain it. */
export const DAY_CLASS: Readonly<Record<PlayerDay["kind"], string>> = {
  counted: "bg-foreground text-background",
  fits: "border border-foreground/50 text-foreground",
  clears: "bg-[#FDE68A] text-[#78350F]",
  none: "bg-muted text-muted-foreground",
};

/** The days left, filled on the nights that count. */
export function DayChips({ player, dates }: { player: WeekPickup; dates: readonly string[] }) {
  return (
    <span className="mt-0.5 flex gap-0.5 md:ml-auto md:mr-3 md:mt-0">
      <span className="sr-only">{playerDaysText(player)}</span>
      {dates.length > MOST_DAYS ? (
        <span aria-hidden className="text-[0.6875rem] font-normal text-muted-foreground">
          {countText(player.countedNights.length, "night counts", "nights count")}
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

const KEY =
  "mr-1 inline-flex size-[13px] items-center justify-center rounded text-[0.5rem] font-bold align-[-1px]";

/** What a filled and an outlined day mean. */
export function DayKey() {
  return (
    <p className="flex flex-wrap gap-x-3">
      <span>
        <span aria-hidden className={cn(KEY, DAY_CLASS.counted)}>
          F
        </span>
        Counted
      </span>
      <span>
        <span aria-hidden className={cn(KEY, DAY_CLASS.fits)}>
          S
        </span>
        Fits, but not counted
      </span>
    </p>
  );
}
