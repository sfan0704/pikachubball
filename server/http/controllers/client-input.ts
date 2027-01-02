import { ZodError, type z } from "zod";
import { ValidationError } from "../../../shared/api/errors";

/**
 * Parses something the client sent (params, query, body). A refusal is the
 * client's fault, so it becomes VALIDATION_ERROR naming the failing paths.
 * Server-side parses (our own responses, Yahoo or database payloads) must not
 * use this: a bare ZodError reaching the error handler is a server failure.
 */
export function parseClientInput<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  try {
    return schema.parse(value) as z.infer<T>;
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ValidationError(
        "Validation error",
        error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
      );
    }
    throw error;
  }
}
