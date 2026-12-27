import { AUTHORIZATION_ID_PATTERN } from "../../../shared/api/agents";

/** Holds where to go after Yahoo sign-in, for the few minutes a sign-in takes. */
export const RETURN_PATH_COOKIE = "pikachubball-return";

/** How long a sign-in may take before the return path is forgotten. */
export const RETURN_PATH_MAX_AGE_SECONDS = 600;

/**
 * The page to return to after Yahoo sign-in, or null. Only the agent consent
 * page can be returned to, rebuilt from its one parameter, so the value can
 * never send the browser to another site or path (open redirect).
 */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/oauth/consent?")) {
    return null;
  }
  const params = new URLSearchParams(value.slice("/oauth/consent?".length));
  const id = params.get("authorization_id");
  if ([...params.keys()].length !== 1 || id === null || !AUTHORIZATION_ID_PATTERN.test(id)) {
    return null;
  }
  return `/oauth/consent?authorization_id=${id}`;
}
