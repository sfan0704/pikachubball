/**
 * What a daily-report rule answers (FAN-220): yes, no, or not checked, always
 * with the numbers behind it. "No" is only ever a measured no: when the data a
 * rule still needs is missing, the answer is "not-checked".
 */

/** A rule's answer. */
export type CheckResult = "yes" | "no" | "not-checked";

/** A rule's answer with the numbers behind it; an unknown number is null, never 0. */
export interface Check<Numbers extends object> {
  readonly result: CheckResult;
  readonly numbers: Numbers;
}

/** One condition of a rule: whether it holds, or null when its data is missing. */
export type Condition = boolean | null;

/** Every condition holds. One that measurably fails settles it, whatever else is missing. */
export function allOf(conditions: readonly Condition[]): Condition {
  if (conditions.includes(false)) {
    return false;
  }
  return conditions.includes(null) ? null : true;
}

/** At least `needed` conditions hold, counting the unknown ones both ways. */
export function atLeast(needed: number, conditions: readonly Condition[]): Condition {
  const holding = conditions.filter((condition) => condition === true).length;
  const unknown = conditions.filter((condition) => condition === null).length;
  if (holding >= needed) {
    return true;
  }
  return holding + unknown >= needed ? null : false;
}

/** A comparison of numbers that may be unknown: null when either is. */
export function known(
  first: number | null,
  second: number | null,
  holds: (first: number, second: number) => boolean
): Condition {
  return first === null || second === null ? null : holds(first, second);
}

/** The rule's answer from its condition. */
export function checked<Numbers extends object>(
  condition: Condition,
  numbers: Numbers
): Check<Numbers> {
  return { result: condition === null ? "not-checked" : condition ? "yes" : "no", numbers };
}
