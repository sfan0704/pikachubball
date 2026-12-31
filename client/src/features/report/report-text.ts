/** How the report writes lists, counts and minutes. */
import { UNAVAILABLE } from "@/features/league/categories";

/** Whether a check couldn't be made, which is never the same as "no". */
export function isUnchecked({ result }: { result: "yes" | "no" | "not-checked" }): boolean {
  return result === "not-checked";
}

/** "28, 24 and 29". */
export function listText(items: readonly (string | number)[]): string {
  return items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "1 foul", "3 fouls". */
export function countText(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** One game's minutes, whole as box scores print them; "—" when unknown. */
export function minutesText(minutes: number | null): string {
  return minutes === null ? UNAVAILABLE : String(Math.round(minutes));
}

/** A median of several games' minutes, to the half: "26.5"; "—" when unknown. */
export function usualMinutesText(minutes: number | null): string {
  return minutes === null ? UNAVAILABLE : String(Math.round(minutes * 2) / 2);
}

/** A sentence that opens with what it is about, in bold. */
export interface Note {
  readonly tag: string;
  readonly text: string;
}
