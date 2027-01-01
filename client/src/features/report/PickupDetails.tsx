import type { CategoryChance, StreamPlanView, WeekPickup } from "@shared/api/daily-report";
import type { LeagueCategory } from "@shared/domain";
import { DetailsDescription, DetailsTitle } from "@/features/daily-stats/DetailsPanel";
import { weekdayOf } from "@/features/daily-stats/players-model";
import { categoryLabel } from "@/features/league/categories";
import { monthDayText } from "./report-day-text";
import { chanceAfterText, chanceText, usesText, winsText, type AddsLeft } from "./streaming-text";

/** More nights than this don't fit a column heading. */
const MOST_NAMED = 3;

/** What the plan does with a night that fits: it waits, starts, counts, or leaves it to a later add. */
function nightRole(night: string, counted: readonly string[]): string {
  if (counted.includes(night)) {
    return night === counted[0] ? "Start" : "Counted";
  }
  return night < counted[0] ? "Wait" : "Later add";
}

interface NightPlanProps {
  player: WeekPickup;
  nameOf: (night: string) => string;
}

/** The nights that fit an open slot, each with what the plan does with it. */
function NightPlan({ player: { countedNights, unusedNights }, nameOf }: NightPlanProps) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Nights that fit an open slot">
      {[...countedNights, ...unusedNights].sort().map((night) => (
        <li
          key={night}
          className={`flex min-w-16 flex-col items-center rounded-lg border px-2.5 py-1 leading-tight ${
            countedNights.includes(night)
              ? "border-foreground bg-foreground text-background"
              : "border-foreground/40"
          }`}
        >
          <span className="text-[0.6875rem]">{nameOf(night)}</span>{" "}
          <span className="text-[0.8125rem] font-semibold">{nightRole(night, countedNights)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Each category's chance now, after the player's own nights and, when the plan has them, with later adds. */
function ChancesTable({
  plan,
  categories,
  chances,
  nights,
}: Pick<PickupDetailsProps, "plan" | "categories" | "chances"> & { nights: string }) {
  const hasLater = plan.plannedAdds > 1;
  const head = "pb-2 pl-2 font-medium";
  return (
    <table className="w-full text-[0.8125rem] tabular-nums" data-testid="pickup-chances">
      <thead>
        <tr className="text-right align-bottom">
          <th scope="col" className="pb-2 text-left font-medium">
            Chance to win
          </th>
          <th scope="col" className={head}>
            Now
          </th>
          <th scope="col" className={head}>
            After {nights}
          </th>
          {hasLater && (
            <th scope="col" className={head}>
              With later adds
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {categories.map((category) => {
          const { statId } = category;
          const now = chances[statId];
          const after = (of: Readonly<Record<string, number | null>>) =>
            chanceAfterText(now, of[statId] ?? null);
          return (
            <tr key={statId} className="border-t text-right">
              <th scope="row" className="py-1.5 text-left font-medium">
                {categoryLabel(category)}
              </th>
              <td className="py-1.5">{chanceText(now.chance, now.settled)}</td>
              <td className="py-1.5">{after(plan.chancesAfterOwnNights)}</td>
              {hasLater && (
                <td className="py-1.5 font-semibold">{after(plan.chancesAfterLaterAdds)}</td>
              )}
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr className="border-t-2 border-foreground/20 font-semibold">
          <th scope="row" colSpan={2} className="py-2 text-left font-semibold">
            Category wins added
          </th>
          <td className="py-2 text-right">{winsText(plan.ownWinsAdded)}</td>
          {hasLater && <td className="py-2 text-right">{winsText(plan.winsAdded)}</td>}
        </tr>
      </tfoot>
    </table>
  );
}

interface PickupDetailsProps {
  player: WeekPickup;
  plan: StreamPlanView;
  /** The categories the user hasn't punted. */
  categories: readonly LeagueCategory[];
  /** Each category's chance before any add, by stat id. */
  chances: Readonly<Record<string, CategoryChance>>;
  addsLeft: AddsLeft;
  /** Whether the week is so long that a weekday could mean two nights. */
  isLongWeek: boolean;
}

/** How one open spot that starts with this player would change the chance to win each category. */
export function PickupDetails({
  player,
  plan,
  categories,
  chances,
  addsLeft,
  isLongWeek,
}: PickupDetailsProps) {
  const { countedNights } = player;
  const nameOf = isLongWeek ? monthDayText : weekdayOf;
  const nights =
    countedNights.length > MOST_NAMED
      ? `${countedNights.length} nights`
      : countedNights.map(nameOf).join(", ");
  return (
    <div className="space-y-4">
      {/* Right padding keeps the name clear of the sheet's close button. */}
      <header className="space-y-1 pr-10">
        <DetailsTitle className="text-lg font-semibold leading-tight">{player.name}</DetailsTitle>
        <DetailsDescription className="text-sm text-muted-foreground">
          {player.eligiblePositions.join(", ")} · {usesText(plan.plannedAdds, addsLeft)}
        </DetailsDescription>
      </header>
      <NightPlan player={player} nameOf={nameOf} />
      <ChancesTable plan={plan} categories={categories} chances={chances} nights={nights} />
    </div>
  );
}
