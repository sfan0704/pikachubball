import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { leagueIdHits } from "../../../server/dev/league-id-scan";

const DIR = "tests/backend/fixtures/yahoo";
const files = readdirSync(DIR, { recursive: true })
  .map(String)
  .filter((name) => name.endsWith(".json") || name.endsWith(".md"));

/** Patterns that must never appear in a committed recording. */
const FORBIDDEN: [string, RegExp][] = [
  ["an email address", /[\w.+-]+@[\w-]+\.[\w.]+/],
  ["a Yahoo GUID", /"guid":\s*"[A-Z0-9]{20,}"/],
  ["a bearer <redacted> OAuth token", /(access_token|refresh_token|Bearer\s)\S{10,}/i],
  ["a client secret", /client_secret/i],
  ["a profile or logo image address", /(yimg\.com|cloudinary|fantasy-logos|\.jpg|\.png)/i],
  [
    "an invitation link or key",
    /(invitation\?key=|ikey=|(short_invitation_url|invite_url)":\s*"(?!https:\/\/example\.invalid\/scrubbed"|scrubbed"))/i,
  ],
  [
    "non-Latin text (team and league names are scrubbed)",
    /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u,
  ],
];

describe("recorded Yahoo responses carry no secrets or personal details", () => {
  it("has recordings to scan", () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
  });

  it.each(files)("%s", (file) => {
    const text = readFileSync(join(DIR, file), "utf8");

    for (const [what, pattern] of FORBIDDEN) {
      expect(pattern.test(text), `${file} contains ${what}`).toBe(false);
    }
  });
});

describe("no real league identifiers anywhere in the repo", () => {
  // Built, not written, so the planted ID does not itself trip the repo scan.
  const planted = ["424", "242"].join("");
  it("scans every tracked text file in all four identifier forms", () => {
    const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
    const hits: string[] = [];
    for (const file of tracked) {
      const text = readFileSync(file, "utf8");
      if (text.includes("\0")) {
        continue;
      }
      for (const hit of leagueIdHits(text)) {
        hits.push(`${file}: ${hit.form}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it.each([
    ["a fixture", `{"league_key":"478.l.${planted}"}`],
    ["a doc", `Recorded in league 478.l.${planted}, scrubbed.`],
    ["a source comment", `// the recorded league 478.l.${planted}.t.10`],
    ["the typed league_id form", `- \`league_id\`: string = "${planted}"`],
    ["a renew field", `- \`renew\`: string = "466_${planted}"`],
    ["a league page URL", `"url": "https://basketball.fantasysports.yahoo.com/nba/${planted}/1"`],
  ])("fails when an unallowlisted league id is planted in %s", (_where, text) => {
    expect(leagueIdHits(text)).not.toEqual([]);
  });

  it("keeps the multi-league recording's distinct leagues distinct", () => {
    const text = readFileSync(join(DIR, "captured/user-leagues.json"), "utf8");
    const keys = new Set([...text.matchAll(/"league_key":\s*"(\d+\.l\.\d+)"/g)].map((m) => m[1]));
    expect(keys.size).toBe(19);
  });
});
