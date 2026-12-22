// Measures the real games each team played in every week of a league so far, so
// FAN-170 can set the cut-off that marks an intentional-sitting week from data.
// Usage: npm run capture:yahoo-league-games [-- <league_key>]
// Default: your newest NBA league. Sign-in works as in capture-yahoo.ts. Every call
// is a read-only GET of the same scoreboard the app reads, parsed by the app's own
// parser, so "played" matches the score card. Output goes to
// yahoo-research/league-games/ (gitignored): it names the league's teams, so it is
// shared privately and never committed.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TeamTable } from "../shared/domain";
import { parseWeekTable } from "../server/fantasy/league-tables";
import {
  accessToken,
  fetchJson,
  LEAGUE_KEY,
  leaguesOf,
  USER_TEAMS_PATH,
} from "./yahoo-capture-client";
import {
  cutOffCounts,
  lowestShares,
  weekShares,
  teamWeeks,
  type TeamWeekShare,
} from "./league-games/summary";

const OUTPUT_DIR = join("yahoo-research", "league-games");
const FRACTIONS = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
const LOWEST = 15;

async function scoreboard(token: string, path: string, week?: number): Promise<TeamTable> {
  const table = parseWeekTable(await fetchJson(path, token), new Date().toISOString(), week);
  console.log(`GET ${path} -> ok`);
  return table;
}

/** Every week of the league so far, the one in progress last. */
async function seasonWeeks(token: string, leagueKey: string): Promise<TeamTable[]> {
  const current = await scoreboard(token, `/league/${leagueKey};out=settings,scoreboard`);
  const { startWeek, currentWeek } = current.settings;
  const finished: TeamTable[] = [];
  for (let week = startWeek; week < currentWeek; week += 1) {
    const path = `/league/${leagueKey};out=settings/scoreboard;week=${week}`;
    finished.push(await scoreboard(token, path, week));
  }
  return [...finished, current];
}

async function pickLeague(token: string, chosen: string | undefined): Promise<string> {
  if (chosen) {
    return chosen;
  }
  const [newest] = leaguesOf(await fetchJson(USER_TEAMS_PATH, token));
  if (!newest) {
    throw new Error("You have no NBA league on Yahoo");
  }
  return newest;
}

function percent(value: number | null): string {
  return value === null ? "unknown" : `${Math.round(value * 100)}%`;
}

function row(team: TeamWeekShare): string {
  const cells = [
    team.week,
    team.teamName,
    team.played ?? "unknown",
    team.medianPlayed ?? "unknown",
    percent(team.share),
    percent(team.pointsShare),
  ];
  return `| ${cells.join(" | ")} |`;
}

function report(leagueKey: string, currentWeek: number, shares: TeamWeekShare[]): string {
  const counts = cutOffCounts(shares, FRACTIONS).map(
    (count) => `| ${percent(count.fraction)} | ${count.skipped} of ${count.judged} |`
  );
  return [
    `# Games played per team per week, ${leagueKey}`,
    "",
    `Week ${currentWeek} is in progress: its games are played so far.`,
    "",
    "## Team-weeks under each cut-off (fraction of the week's median games)",
    "",
    "| Cut-off | Skipped |",
    "| --- | --- |",
    ...counts,
    "",
    `## Lowest ${LOWEST} team-weeks`,
    "",
    "| Week | Team | Played | Week median | Share | Points share |",
    "| --- | --- | --- | --- | --- | --- |",
    ...lowestShares(shares, LOWEST).map(row),
    "",
    "## Every team-week",
    "",
    "| Week | Team | Played | Week median | Share | Points share |",
    "| --- | --- | --- | --- | --- | --- |",
    ...shares.map(row),
    "",
  ].join("\n");
}

async function main(): Promise<void> {
  const [chosenLeague, ...rest] = process.argv.slice(2);
  if (rest.length > 0 || (chosenLeague && !LEAGUE_KEY.test(chosenLeague))) {
    throw new Error("Pass a league key such as 466.l.12345, or nothing to pick one");
  }
  const token = await accessToken();
  const leagueKey = await pickLeague(token, chosenLeague);
  const tables = await seasonWeeks(token, leagueKey);
  const currentWeek = tables[tables.length - 1].settings.currentWeek;
  const shares = tables.flatMap((table) => weekShares(teamWeeks(table)));
  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(join(OUTPUT_DIR, "games.json"), `${JSON.stringify(shares, null, 2)}\n`);
  await writeFile(join(OUTPUT_DIR, "games.md"), report(leagueKey, currentWeek, shares));
  console.log(`Wrote games.json and games.md to ${OUTPUT_DIR}/. Attach games.md in the project.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
