import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { REPORT_CUTOFFS, type Shade } from "@shared/domain";
import type { AnalyticsView } from "@/features/league/screens";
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
    <dl className="grid grid-cols-[7.375rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-lg bg-background px-2.5 py-2">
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
    "How much the diff should change over the rest of the week, without players who are out",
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
    text: "Unlikely to flip without adding players.",
  },
];

const AVAILABLE_CELLS: readonly CellMeaning[] = [
  {
    cells: [
      [1, "good", "2.2"],
      [2, "good", "2.6"],
    ],
    bold: "Top quarter, top tenth",
    text: "of available players, by 30-day average.",
  },
];

const DAY =
  "flex size-[15px] min-w-0! h-[15px]! items-center justify-center rounded text-[9px] font-bold";

function DayKeys() {
  return (
    <>
      <Key
        mark={
          <>
            <span className={`${DAY} bg-foreground text-background`}>W</span>
            <span className={`${DAY} bg-muted text-muted-foreground`}>T</span>
          </>
        }
      >
        <b className="font-semibold">Dark day:</b> a game that fits one of your open slots.
      </Key>
      <Key mark={<span className={`${DAY} bg-[#FDE68A] text-[#78350F]`}>T</span>}>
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
        This week is sorted by the categories still in play, times the games that fit your open
        slots. Rest of season is sorted by season averages. Punted categories don&apos;t count.
      </p>
      <ul className="space-y-2">
        <CellKeys meanings={AVAILABLE_CELLS} />
        <DayKeys />
      </ul>
    </>
  );
}

const INFO = {
  daily: {
    title: "How to read Daily recap",
    text: "Each number is that game minus the player's average over the last 30 days. With under 6 games in that time, all their games this season count.",
    Keys: DailyKeys,
  },
  weekly: {
    title: "How to read Weekly outlook",
    text: "Diff is your total minus your opponent's.",
    Keys: WeeklyKeys,
  },
} as const satisfies Record<AnalyticsView, object>;

/** The round ⓘ beside the view toggle: what every number, color and mark of the view means. */
export function ReportInfo({ view }: { view: AnalyticsView }) {
  const { title, text, Keys } = INFO[view];
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="How to read this"
          className="size-8 shrink-0 rounded-full border border-[#9CA3AF] text-[11px] font-bold text-[#374151] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-foreground"
        >
          i
        </button>
      </DialogTrigger>
      <DialogContent data-testid="report-info">
        <DialogTitle className="pr-10 text-base font-bold">{title}</DialogTitle>
        <DialogDescription className="text-[0.8125rem] leading-normal text-muted-foreground">
          {text}
        </DialogDescription>
        <div className="space-y-3 text-[0.8125rem] leading-snug">
          <Keys />
        </div>
      </DialogContent>
    </Dialog>
  );
}
