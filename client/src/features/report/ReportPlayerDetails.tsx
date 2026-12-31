import type { ReportedPlayer, ReportValue } from "@shared/api/daily-report";
import type { LeagueCategory } from "@shared/domain";
import { DetailsDescription, DetailsTitle } from "@/features/daily-stats/DetailsPanel";
import { InjuryTag } from "@/features/daily-stats/InjuryTag";
import {
  averageValueText,
  cardValueText,
  categoryLabel,
  UNAVAILABLE,
} from "@/features/league/categories";
import { cn } from "@/lib/utils";
import { monthDayText } from "./report-day-text";
import { checkLines, reportGameText, type CheckLine } from "./player-findings";
import { minutesText } from "./report-text";
import { ReportHeading } from "./ReportCard";

function Heading({ title, detail }: { title: string; detail: string }) {
  return (
    <th scope="col" className="pb-2 pl-2 text-right align-bottom font-medium">
      <span className="block">{title}</span>
      <span className="block text-[0.6875rem] font-normal text-muted-foreground">{detail}</span>
    </th>
  );
}

/** One row of the table: that game, the last 14 days and the season. */
function StatRow({
  label,
  game,
  parts = null,
  averages,
}: {
  label: string;
  game: string;
  /** Makes and attempts in the game, "6/9". */
  parts?: string | null;
  averages: readonly [string, string];
}) {
  return (
    <tr className="border-t">
      <th scope="row" className="py-1.5 text-left font-medium">
        {label}
      </th>
      <td className="py-1.5 text-right tabular-nums">
        {game}
        {parts !== null && <span className="text-[0.6875rem] text-muted-foreground"> {parts}</span>}
      </td>
      <td className="py-1.5 text-right tabular-nums">{averages[0]}</td>
      <td className="py-1.5 text-right tabular-nums">{averages[1]}</td>
    </tr>
  );
}

function partsText(value: ReportValue | undefined): string | null {
  return value?.numerator === undefined || value.denominator === undefined
    ? null
    : `${value.numerator}/${value.denominator}`;
}

/** The game beside the player's form, in minutes and every league category. */
function FormTable({
  player,
  reportDate,
  categories,
}: {
  player: ReportedPlayer;
  reportDate: string;
  categories: readonly LeagueCategory[];
}) {
  const { line, form } = player;
  const average = ({ averages }: typeof form.season, category: LeagueCategory) => {
    const value = averages[category.statId]?.value ?? null;
    return value === null ? UNAVAILABLE : averageValueText(category, value);
  };
  const perGame = ({ minutesPerGame }: typeof form.season) =>
    minutesPerGame.value === null ? UNAVAILABLE : minutesPerGame.value.toFixed(1);
  return (
    <table className="w-full text-[0.8125rem]" data-testid="report-form">
      <thead>
        <tr>
          <td className="w-12" />
          <Heading title={monthDayText(reportDate)} detail={reportGameText(line.game)} />
          <Heading title="Last 14 days" detail={`${form.last14.gamesPlayed} GP`} />
          <Heading title="Season" detail={`${form.season.gamesPlayed} GP`} />
        </tr>
      </thead>
      <tbody>
        <StatRow
          label="MIN"
          game={minutesText(line.minutes.value)}
          averages={[perGame(form.last14), perGame(form.season)]}
        />
        {categories.map((category) => {
          const stat = line.stats[category.statId];
          const value = stat?.value ?? null;
          return (
            <StatRow
              key={category.statId}
              label={categoryLabel(category)}
              game={value === null ? UNAVAILABLE : cardValueText(category, value)}
              parts={partsText(stat)}
              averages={[average(form.last14, category), average(form.season, category)]}
            />
          );
        })}
      </tbody>
    </table>
  );
}

const RESULT_TEXT: Readonly<Record<CheckLine["result"], string>> = {
  yes: "Yes",
  no: "No",
  "not-checked": "Not checked",
};

/** Every check with its answer and the numbers behind it. */
function Checks({
  player,
  categories,
}: {
  player: ReportedPlayer;
  categories: readonly LeagueCategory[];
}) {
  return (
    <section className="space-y-1">
      <ReportHeading>What was checked</ReportHeading>
      <ul className="text-xs leading-snug" data-testid="report-checks">
        {checkLines(player, categories).map(({ label, result, detail }) => (
          <li key={label} className="grid grid-cols-[6rem_5rem_minmax(0,1fr)] gap-2 border-t py-2">
            <span className="font-semibold">{label}</span>
            <span
              className={cn(
                result === "yes" && "font-bold",
                result === "not-checked" && "italic text-muted-foreground"
              )}
            >
              {RESULT_TEXT[result]}
            </span>
            <span className="text-muted-foreground">{detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One player's game beside their form, then everything the report checked; in a sheet or a panel. */
export function ReportPlayerDetails({
  player,
  reportDate,
  categories,
}: {
  player: ReportedPlayer;
  reportDate: string;
  categories: readonly LeagueCategory[];
}) {
  const injury = player.injury.tag;
  return (
    <div className="space-y-4">
      {/* Right padding keeps the name clear of a sheet's close button. */}
      <header className="space-y-1 pr-10">
        <DetailsTitle className="text-lg font-semibold leading-tight">{player.name}</DetailsTitle>
        <DetailsDescription className="text-sm text-muted-foreground">
          {player.eligiblePositions.join(", ")} · {player.nbaTeam}
        </DetailsDescription>
        {injury !== null && (
          <p className="flex items-center gap-2 text-sm">
            <InjuryTag player={{ playerKey: player.playerKey, injuryToday: injury }} />
            <span>{injury.reason}</span>
          </p>
        )}
      </header>
      <FormTable player={player} reportDate={reportDate} categories={categories} />
      <Checks player={player} categories={categories} />
    </div>
  );
}
