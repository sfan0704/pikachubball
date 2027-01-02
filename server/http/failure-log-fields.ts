import type { ZodError } from "zod";
import { AppError, type ErrorCode } from "../../shared/api/errors";

/** What a log line says about a failure: the error code and, for an unreadable Yahoo response, which paths failed. */
export interface FailureLogFields {
  readonly code: ErrorCode | "UNEXPECTED";
  readonly problems?: readonly string[];
  /** Yahoo's HTTP status when the failure came from Yahoo refusing a call. */
  readonly providerStatus?: number;
}

function problemsOf(details: unknown): readonly string[] | undefined {
  if (typeof details !== "object" || details === null || !("problems" in details)) {
    return undefined;
  }
  const { problems } = details;
  return Array.isArray(problems) && problems.every((problem) => typeof problem === "string")
    ? problems
    : undefined;
}

/** Yahoo's status, when the app error wraps a Yahoo refusal as its cause. */
function providerStatusOf(error: AppError): number | undefined {
  const cause = error.cause as { response?: { status?: unknown } } | undefined;
  return typeof cause?.response?.status === "number" ? cause.response.status : undefined;
}

/**
 * The log fields for an error. The problems list holds schema paths and zod
 * messages, never values from Yahoo, so it is safe to log; without it an
 * unreadable response looks the same as Yahoo being down.
 */
export function failureLogFields(error: unknown): FailureLogFields {
  if (!(error instanceof AppError)) {
    return { code: "UNEXPECTED" };
  }
  const problems = problemsOf(error.details);
  const providerStatus = providerStatusOf(error);
  return {
    code: error.code,
    ...(problems === undefined ? {} : { problems }),
    ...(providerStatus === undefined ? {} : { providerStatus }),
  };
}

/**
 * What a log line may say about a server-side parse failure: failing paths
 * with their issue codes, and stack frames for the parse site. Never issue
 * messages or the error message — those can quote the failing value, and an
 * Error stack starts with its message.
 */
export function parseFailureLogFields(error: ZodError): {
  problems: string[];
  frames: string[];
} {
  return {
    problems: error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.code}`),
    frames: (error.stack ?? "")
      .split("\n")
      .filter((line) => line.trimStart().startsWith("at "))
      .map((line) => line.trim())
      .slice(0, 5),
  };
}
