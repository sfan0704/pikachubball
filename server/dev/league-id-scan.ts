/**
 * Structural scan for Yahoo league identifiers in text, in every form they
 * appear: league/team keys, renew fields, `league_id` fields (including the
 * typed documentation form) and league page URLs. A league ID is personal
 * data, so committed text may only carry the synthetic IDs allowlisted here;
 * adding one is a deliberate, reviewable edit to this file.
 */

/** Synthetic league IDs allowed in committed text, each with its purpose. */
const ALLOWLISTED: ReadonlyMap<string, string> = new Map([
  ["12345", "example league in docs, scripts and tool descriptions"],
  ["999999", "nonexistent league in access tests"],
]);

/** Whether an ID is synthetic: allowlisted, a small unit-test number, or renumbered. */
export function isAllowlistedLeagueId(id: string): boolean {
  if (ALLOWLISTED.has(id) || id.length <= 3) {
    return true;
  }
  // 100000 is the seed/stand-in league; 100001-100099 are the scrubber's
  // renumbered recordings, one synthetic ID per real league.
  const numeric = Number(id);
  return numeric >= 100000 && numeric <= 100099;
}

/** One non-allowlisted league identifier found in text. */
export interface LeagueIdHit {
  form: string;
  id: string;
}

const PATTERNS: readonly (readonly [string, RegExp])[] = [
  ["league key", /\b\d{3}\.l\.(\d+)\b/g],
  ["renew field", /\brenewe?d?["'`]?\s*(?::\s*string\s*)?[:=]\s*\\?["'`]?\d{3}_(\d+)/g],
  ["league_id field", /league_id["'`]?\s*(?::\s*string\s*)?[:=]\s*\\?["'`]?(\d+)/g],
  ["league page URL", /\/nba\/(\d+)\//g],
];

/** Every non-allowlisted league identifier in the text, by form. */
export function leagueIdHits(text: string): LeagueIdHit[] {
  const hits: LeagueIdHit[] = [];
  for (const [form, pattern] of PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const id = match[1] as string;
      if (!isAllowlistedLeagueId(id)) {
        hits.push({ form, id });
      }
    }
  }
  return hits;
}
