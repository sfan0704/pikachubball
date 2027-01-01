import type { ReactNode } from "react";
import { REPORT_CUTOFFS, type Shade } from "@shared/domain";
import { InfoDialog } from "@/features/daily-stats/InfoDialog";
import type { AnalyticsView } from "@/features/league/screens";
import { DAY_CLASS } from "./DayChips";
import { ShadeCell, type Tone } from "./ShadeCell";

/** What a mark looks like beside what it means. */
function Key({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[4.875rem_minmax(0,1fr)] items-center gap-3">
      <span className="flex justify-center gap-1 [&>*]:h-[26px] [&>*]:min-w-9" aria-hidden>
        {mark}
      </span>
      <span>{children}</span>
    </li>
  );
}

function Terms({ items }: { items: readonly (readonly [term: string, meaning: string])[] }) {
  return (
    <dl className="grid grid-cols-[7.375rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
      {items.map(([term, meaning]) => (
        <div key={term} className="contents">
          <dt className="font-semibold">{term}</dt>
          <dd className="text-muted-foreground">{meaning}</dd>
        </div>
      ))}
    </dl>
  );
}

const SUBHEADING = "text-xs font-semibold text-muted-foreground";

/** What a colored cell means: samples of it, the meaning in bold, and the rest of the sentence. */
interface CellMeaning {
  readonly cells: readonly (readonly [shade: Shade, tone: Tone, text: string])[];
  readonly bold: string;
  readonly text: string;
}

function CellKeys({ meanings }: { meanings: readonly CellMeaning[] }) {
  return meanings.map(({ cells, bold, text }) => (
    <Key
      key={bold}
      mark={cells.map(([shade, tone, sample]) => (
        <ShadeCell key={sample} shade={shade} tone={tone}>
          {sample}
        </ShadeCell>
      ))}
    >
      <b className="font-semibold">{bold}</b> {text}
    </Key>
  ));
}

const DAILY_CELLS: readonly CellMeaning[] = [
  {
    cells: [
      [1, "good", "+9"],
      [1, "bad", "−9"],
    ],
    bold: "Unusual.",
    text: "About 1 game in 7 is this far off.",
  },
  {
    cells: [
      [2, "good", "+14"],
      [2, "bad", "−12"],
    ],
    bold: "Very unusual.",
    text: "About 1 game in 16.",
  },
  {
    cells: [
      [1, "good", "−4"],
      [1, "bad", "+4"],
    ],
    bold: "Green is good, red is bad",
    text: "for that team. Fewer turnovers or fouls is green.",
  },
  {
    cells: [
      [1, "neutral", "+6"],
      [2, "neutral", "+11"],
    ],
    bold: "Shot attempts,",
    text: "under each percentage. Gray, because more shots can help or hurt.",
  },
  { cells: [[0, "neutral", "·"]], bold: "Normal night", text: "for that stat." },
];

const CAUSES = [
  ["blowout", `Decided by ${REPORT_CUTOFFS.blowoutMargin} or more, and sat early`],
  ["x fouls", `${REPORT_CUTOFFS.foulTroubleFouls} or more, and it cut the minutes`],
  [
    "min ↑ / ↓",
    `Well above or below normal in each of the last ${REPORT_CUTOFFS.trendGames} close games`,
  ],
  ["starting / benched", "Role changed, and so did the minutes"],
  ["hot 14 days", "Shooting well above season average"],
  ["unexplained", "Minutes far off, none of these fit"],
] as const;

function DailyKeys() {
  return (
    <>
      <ul className="space-y-2">
        <CellKeys meanings={DAILY_CELLS} />
      </ul>
      <ul className="md:hidden">
        <Key mark={<ShadeCell>→</ShadeCell>}>
          <b className="font-semibold">More to see</b> if you swipe.
        </Key>
      </ul>
      <h3 className={SUBHEADING}>Why it happened</h3>
      <Terms items={CAUSES} />
    </>
  );
}

const DIFF_ROWS = [
  ["Total diff", "The diff right now. It splits into the two rows under it"],
  ["Games played", "Diff because one team has played more games, at average play"],
  ["Player perf", "Diff because players did better or worse than their 30-day average"],
  [
    "Games left",
    "How much the diff should change over the rest of the week, from season averages, without players who are out",
  ],
  ["Final diff", "Total diff plus games left"],
] as const;

const DIFF_CELLS: readonly CellMeaning[] = [
  {
    cells: [
      [1, "good", "+7"],
      [1, "bad", "−5"],
    ],
    bold: "Could still flip.",
    text: "Green is ahead, red is behind.",
  },
  {
    cells: [
      [2, "good", "+21"],
      [2, "bad", "−67"],
    ],
    bold: "Likely decided.",
    text: "Luck alone rarely flips a gap this big.",
  },
];

const WEEK_TERMS = [
  ["Chance now", "Your chance to win the category as both teams stand. A tie counts as half"],
  [
    "Wins",
    "Category wins one open spot adds over the week if this player is first and the best adds follow",
  ],
  ["Own", "The part that comes from this player's own games"],
] as const;

const DAY =
  "flex size-[15px] min-w-0! h-[15px]! items-center justify-center rounded text-[9px] font-bold";

function DayKeys() {
  return (
    <>
      <Key
        mark={
          <>
            <span className={`${DAY} ${DAY_CLASS.counted}`}>W</span>
            <span className={`${DAY} ${DAY_CLASS.none}`}>T</span>
          </>
        }
      >
        <b className="font-semibold">Dark day:</b> a game in one of your open slots that the wins
        count.
      </Key>
      <Key mark={<span className={`${DAY} ${DAY_CLASS.fits}`}>S</span>}>
        <b className="font-semibold">Outlined day:</b> fits too, but waiting or a later add brings
        more.
      </Key>
      <Key mark={<span className={`${DAY} ${DAY_CLASS.clears}`}>T</span>}>
        <b className="font-semibold">Amber day:</b> on waivers, clears that day.
      </Key>
    </>
  );
}

function WeeklyKeys() {
  return (
    <>
      <Terms items={DIFF_ROWS} />
      <ul className="space-y-2">
        <CellKeys meanings={DIFF_CELLS} />
      </ul>
      <h3 className={SUBHEADING}>Available players</h3>
      <p className="text-muted-foreground">
        This week is sorted by the category wins one open spot could add. It uses your adds left
        only while they help, and doesn&apos;t subtract what you lose by dropping someone. Rest of
        season is sorted by season averages, every category counting the same. Punted categories
        don&apos;t count. Both show season averages and leave out players who are out for the
        season.
      </p>
      <Terms items={WEEK_TERMS} />
      <ul className="space-y-2">
        <DayKeys />
      </ul>
    </>
  );
}

const INFO = {
  daily: {
    title: "How to read Daily recap",
    covers: "Covers the last day whose games are all finished. Games in progress aren't included.",
    text: "Each number is that game minus the player's average over the last 30 days. With under 6 games in that time, all their games this season count.",
    Keys: DailyKeys,
  },
  weekly: {
    title: "How to read Weekly outlook",
    covers:
      "Covers the week up to the last update, live games included. Player perf counts a live game once it's over.",
    text: "Diff is your total minus your opponent's.",
    Keys: WeeklyKeys,
  },
} as const satisfies Record<AnalyticsView, object>;

/** The round ⓘ beside the view toggle: what every number, color and mark of the view means. */
export function ReportInfo({ view }: { view: AnalyticsView }) {
  const { title, covers, text, Keys } = INFO[view];
  return (
    <InfoDialog title={title} description="What the numbers, colors and marks mean.">
      <p className="text-[0.8125rem] font-semibold leading-normal">{covers}</p>
      <p className="text-[0.8125rem] leading-normal text-muted-foreground">{text}</p>
      <div className="space-y-3 text-[0.8125rem] leading-snug">
        <Keys />
      </div>
    </InfoDialog>
  );
}
