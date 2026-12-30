import { ValidationError } from "../../../shared/api/errors";

/**
 * Refuses inputs that only a tool's other view reads, so a call never quietly
 * ignores one: `names` are the inputs `view` doesn't take.
 */
export function refuseInputs<Input extends object>(
  view: string,
  input: Input,
  names: readonly (keyof Input & string)[]
): void {
  const given = names.filter((name) => input[name] !== undefined);
  if (given.length > 0) {
    throw new ValidationError(`view ${view} doesn't take ${given.join(" or ")}; leave it out`);
  }
}
