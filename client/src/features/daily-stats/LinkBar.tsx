import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { SEGMENT_TRACK_CLASS, segmentClass } from "./control-style";

/** One choice in a link bar: where it goes and whether it is what's shown. */
export interface LinkBarItem {
  readonly key: string;
  readonly label: string;
  readonly href: string;
  readonly current: boolean;
}

interface LinkBarProps {
  /** Names the bar for screen readers, for example "Screens". */
  label: string;
  items: readonly LinkBarItem[];
  testId: string;
}

/**
 * A row of links styled as a segmented control. Links, not tabs, because each
 * choice is a URL: refresh, back and shared links keep it.
 */
export function LinkBar({ label, items, testId }: LinkBarProps) {
  return (
    <nav aria-label={label} data-testid={testId}>
      <ul className={SEGMENT_TRACK_CLASS}>
        {items.map((item) => (
          <li key={item.key} className="flex-1">
            <Link
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className={cn("flex items-center justify-center px-3", segmentClass(item.current))}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
