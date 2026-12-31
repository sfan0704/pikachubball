/** The columns of Analytics' tables: the league's categories, each percentage with its attempts. */
import {
  attemptsShownWith,
  isPercentage,
  MINUTES_STAT_ID,
  type LeagueCategory,
} from "@shared/domain";
import { categoryLabel, UNAVAILABLE } from "@/features/league/categories";

/** One column. */
export interface ReportColumn {
  readonly statId: string;
  readonly label: string;
  /** The attempts under a percentage, unless the league counts them in a column of their own. */
  readonly attempts: { readonly statId: string; readonly label: string } | null;
  /** How its values print. */
  readonly kind: "count" | "percentage" | "ratio";
  /** Whether more is better. */
  readonly higherWins: boolean;
}

const ATTEMPT_LABELS: Readonly<Record<string, string>> = { "3": "FGA", "6": "FTA", "9": "3PA" };

const MINUTES: ReportColumn = {
  statId: MINUTES_STAT_ID,
  label: "MIN",
  attempts: null,
  kind: "count",
  higherWins: true,
};

/** A column for each of the league's categories, in its order. */
export function categoryColumns(categories: readonly LeagueCategory[]): ReportColumn[] {
  return categories.map((category) => {
    const attempts = attemptsShownWith(category, categories);
    return {
      statId: category.statId,
      label: categoryLabel(category),
      attempts:
        attempts === null ? null : { statId: attempts, label: ATTEMPT_LABELS[attempts] ?? "ATT" },
      kind: isPercentage(category)
        ? "percentage"
        : category.makeup.kind === "ratio"
          ? "ratio"
          : "count",
      higherWins: category.direction === "higher",
    };
  });
}

/** The same with minutes first, which say most about a game, when the league doesn't count them. */
export function gameColumns(categories: readonly LeagueCategory[]): ReportColumn[] {
  const columns = categoryColumns(categories);
  return columns.some(({ statId }) => statId === MINUTES.statId) ? columns : [MINUTES, ...columns];
}

/** "+9", "−12", "0"; a percentage in points, to `percentDigits`. "—" when unknown. */
export function differenceText(
  difference: number | null,
  { kind }: Pick<ReportColumn, "kind">,
  percentDigits: 0 | 1 = 0
): string {
  if (difference === null) {
    return UNAVAILABLE;
  }
  const digits = { count: 0, percentage: percentDigits, ratio: 2 }[kind];
  const size = Math.abs(kind === "percentage" ? difference * 100 : difference).toFixed(digits);
  return Number(size) === 0 ? "0" : `${difference > 0 ? "+" : "−"}${size}`;
}
