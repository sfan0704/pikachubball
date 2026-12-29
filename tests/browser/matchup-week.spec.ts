import type { Locator, Page } from "@playwright/test";
import {
  pickOpponent,
  shownOpponentKey,
  sidewaysOverflow,
  LEAGUE,
  MY_TEAM,
  accessibilityViolations,
  setScenario,
  signIn,
  expect,
  test,
} from "./support";

/** The fixture's swap of slot-10 players falls in the week before the current one (week 5). */
const SWAP_WEEK = 4;
const MY_TEAM_NUMBER = 11;

function playerKey(slot: number): string {
  return `466.p.${10000 + MY_TEAM_NUMBER * 100 + slot}`;
}

const DROPPED = `466.p.${10000 + MY_TEAM_NUMBER * 100 + 50}`;

test.beforeEach(async () => {
  await setScenario("ok");
});

async function openWeek(page: Page, week?: number): Promise<void> {
  await signIn(page, "a", "Matchup");
  await page
    .getByRole("navigation", { name: "Day or week" })
    .getByRole("link", { name: "Week" })
    .click();
  await expect(page).toHaveURL(/\/matchup\/week$/);
  if (week !== undefined) {
    await page.getByTestId("period-label").click();
    await page
      .getByRole("dialog", { name: "Go to a day or week" })
      .getByRole("link", { name: new RegExp(`^Week ${week} ·`) })
      .click();
    await expect(page).toHaveURL(new RegExp(`/matchup/week/${week}$`));
  }
  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
}

function card(column: Locator, key: string): Locator {
  return column.getByTestId(`week-card-${key}`);
}

/** The sum of a column's counted values; "–" means nothing counted. */
async function columnSum(column: Locator): Promise<number> {
  const values = await column.getByTestId("card-value").allTextContents();
  return values.filter((value) => value !== "–").reduce((sum, value) => sum + Number(value), 0);
}

test("a past week labels the added, dropped, partly and fully benched players", async ({
  page,
}) => {
  await openWeek(page, SWAP_WEEK);
  const column = page.getByTestId(`column-${MY_TEAM}`);

  await expect(card(column.getByTestId("week-roster"), playerKey(10))).toContainText("Added Sat");
  const dropped = card(column.getByTestId("week-dropped"), DROPPED);
  await expect(dropped).toContainText("Dropped Sat");
  await expect(dropped.getByTestId("card-value")).not.toHaveText("–");
  await expect(card(column, playerKey(11)).getByTestId("card-meta")).toHaveText(
    /^1 of \d G counted$/
  );
  await expect(card(column, playerKey(12)).getByTestId("card-meta")).toHaveText("Benched");
  await expect(card(column, playerKey(12)).getByTestId("card-value")).toHaveText("–");
  // No bench in a week: only the player on IL is set apart.
  await expect(column.getByTestId("week-out").getByRole("listitem")).toHaveCount(1);
  await expect(card(column.getByTestId("week-out"), playerKey(13))).toBeVisible();
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
});

test("each column's counted values add up to the grid's team totals", async ({ page }) => {
  await openWeek(page, SWAP_WEEK);
  const opponent = await shownOpponentKey(page);
  for (const category of ["PTS", "REB", "3PM"]) {
    await page
      .getByTestId("totals-grid")
      .getByRole("button", { name: new RegExp(`^${category}`) })
      .click();
    await expect(page.getByTestId("columns-title")).toHaveText(`${category} · Week ${SWAP_WEEK}`);
    const key = { PTS: "12", REB: "15", "3PM": "10" }[category];
    for (const [team, side] of [
      [MY_TEAM, "mine"],
      [opponent, "theirs"],
    ] as const) {
      const total = await page.getByTestId(`grid-${side}-${key}`).textContent();
      expect(await columnSum(page.getByTestId(`column-${team}`))).toBe(Number(total));
    }
  }
});

test("the week stays in the URL, steps a week at a time and comes back to this week", async ({
  page,
}) => {
  await openWeek(page, SWAP_WEEK);
  const period = page.getByTestId("period-label");
  await page.reload();
  await expect(period).toHaveText("Week 4 · Nov 2–8");

  await page.getByRole("link", { name: "Previous week" }).click();
  await expect(page).toHaveURL(/\/matchup\/week\/3$/);
  await expect(period).toHaveText("Week 3 · Oct 26–Nov 1");
  await page.getByRole("link", { name: "This week" }).click();
  await expect(page).toHaveURL(/\/matchup\/week$/);
  await expect(page.getByTestId(`column-${MY_TEAM}`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Next week" })).toHaveCount(0);
});

test("a past day against another team: that week's real opponent first, the day's players", async ({
  page,
}) => {
  await signIn(page, "a", "Matchup");
  await page.getByTestId("period-label").click();
  const picker = page.getByRole("dialog", { name: "Go to a day or week" });
  await picker.getByRole("button", { name: `Days in week ${SWAP_WEEK}` }).click();
  await picker.getByRole("link", { name: "Thu, Nov 5" }).click();
  await expect(page).toHaveURL(/\/matchup\/day\/2026-11-05$/);
  await expect(page.getByTestId("app-header")).toContainText("Week 4 · Nov 2–8");
  await expect(page.getByRole("region", { name: "Team totals" })).toContainText("Week 4 total");
  await expect(page.getByTestId("columns-title")).toContainText("Thu, Nov 5");
  await expect(page.getByTestId("not-your-matchup")).toHaveCount(0);
  const real = await shownOpponentKey(page);

  const other = real.endsWith(".t.1") ? 2 : 1;
  await pickOpponent(page, `Team ${other}`);
  await expect(page.getByTestId("not-your-matchup")).toBeVisible();
  await expect(page.getByTestId(`column-${LEAGUE}.t.${other}`)).toBeVisible();
  await page.getByRole("link", { name: "Next day" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/matchup/day/2026-11-06\\?vs=${LEAGUE}\\.t\\.${other}$`)
  );
  await expect(page.getByTestId("columns-title")).toContainText("Fri, Nov 6");
  await expect(page.getByTestId(`column-${LEAGUE}.t.${other}`)).toBeVisible();
});

test("a day still to come says so, under the period control", async ({ page }) => {
  await signIn(page, "a", "Matchup");
  await page.goto(`/leagues/${LEAGUE}/teams/${MY_TEAM}/matchup/day/2026-11-20`);
  await expect(page.getByTestId("matchup-week")).toHaveText("Fri, Nov 20 hasn't happened yet.");
  await page.getByRole("link", { name: "Previous day" }).click();
  await expect(page.getByTestId("period-label")).toHaveText("Today");
});

test("a week that hasn't started says so", async ({ page }) => {
  await signIn(page, "a", "Matchup");
  await page.goto(`/leagues/${LEAGUE}/teams/${MY_TEAM}/matchup/week/9`);
  await expect(page.getByTestId("matchup-week")).toHaveText("Week 9 hasn't started.");
});

test("a past week has no WCAG 2.1 AA violations", async ({ page }) => {
  await openWeek(page, SWAP_WEEK);
  expect(await accessibilityViolations(page)).toEqual([]);
});
