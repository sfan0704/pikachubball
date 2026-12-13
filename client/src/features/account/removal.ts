/** What deleting the user's data did at Yahoo, as reported by the API. */
export interface RemovalResult {
  revokedAtYahoo: boolean;
}

/** What a finished deletion did, in words, including whether Yahoo confirmed the revocation. */
export function removalMessage(result: RemovalResult): string {
  const done = "Your data was deleted.";
  return result.revokedAtYahoo
    ? `${done} Access was revoked at Yahoo.`
    : `${done} Yahoo did not confirm the revocation; to be sure, remove Pikachu Basketball from your Yahoo account's connected apps.`;
}

/** The sign-in page address that carries a finished deletion, so the page can still report it. */
export function removalDestination(result: RemovalResult): string {
  const params = new URLSearchParams({ removed: "delete", revoked: String(result.revokedAtYahoo) });
  return `/auth?${params.toString()}`;
}

/** The deletion a sign-in page address reports, or null when it reports none or is malformed. */
export function removalFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  const revoked = params.get("revoked");
  if (params.get("removed") !== "delete" || (revoked !== "true" && revoked !== "false")) {
    return null;
  }
  return removalMessage({ revokedAtYahoo: revoked === "true" });
}
