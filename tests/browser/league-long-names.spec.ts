import type { Locator, Page } from "@playwright/test";
import {
  boxOf,
  LEAGUE,
  MY_TEAM,
  setScenario,
  sidewaysOverflow,
  signIn,
  expect,
  test,
} from "./support";

/**
 * League with team names far longer than the stand-in's "Team 9" (FAN-163):
 * the ranks are what each table is for, so a name gives way to them.
 */

const TEAM_9 = `${LEAGUE}.t.9`;
const LONG_NAMES: Record<string, string> = {
  [TEAM_9]: "班西門轉生國王隊原本要拿出真正實力，中了詛咒還沒開始就結束了",
  [MY_TEAM]: "The Extraordinarily Long-Named Basketball Team of Everyone's Dreams",
};

test.beforeEach(async ({ page }) => {
  await setScenario("ok");
  // Only the team names change; every number still comes from the stand-in.
  await page.route(/\/api\/leagues\/[^/]+\/(season|current|\d+)(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { teams: { teamKey: string; teamName: string }[] };
    for (const team of body.teams) {
      team.teamName = LONG_NAMES[team.teamKey] ?? team.teamName;
    }
    await route.fulfill({ response, json: body });
  });
});

/** Fails unless the element sits wholly inside the card, left to right. */
async function expectInside(element: Locator, card: Locator): Promise<void> {
  const [box, outer] = [await boxOf(element), await boxOf(card)];
  expect(box.x).toBeGreaterThanOrEqual(outer.x);
  expect(box.x + box.width).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
}

async function openCategories(page: Page): Promise<Locator> {
  await page
    .getByRole("navigation", { name: "League view" })
    .getByRole("link", { name: "Categories" })
    .click();
  const grid = page.getByRole("table", { name: "Category ranks" });
  await expect(page.getByTestId(/^grid-row-/)).toHaveCount(14);
  return grid;
}

test(
  "Categories keeps every category in view at phone width, names clamped to two lines",
  { tag: "@phone" },
  async ({ page }) => {
    await signIn(page);
    const grid = await openCategories(page);
    const card = page.getByTestId("card-league-categories");

    const headers = grid.getByRole("columnheader");
    await expect(headers).toHaveCount(10);
    for (const header of await headers.all()) {
      await expectInside(header, card);
    }
    for (const cell of await page.getByTestId(`grid-row-${TEAM_9}`).locator("td").all()) {
      await expectInside(cell, card);
    }
    expect(await card.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);

    const name = page.getByTestId(`grid-team-${TEAM_9}`);
    await expect(name).toHaveAttribute("title", LONG_NAMES[TEAM_9]);
    const text = name.locator("span").first();
    const lines = await text.evaluate(
      (element) => element.clientHeight / parseFloat(window.getComputedStyle(element).lineHeight)
    );
    expect(Math.round(lines)).toBe(2);
    expect(await text.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true
    );

    await name.click();
    await expect(page.getByRole("dialog", { name: LONG_NAMES[TEAM_9] })).toBeVisible();
  }
);

test(
  "Standings keeps record, all-play, per game and luck in view at phone width",
  { tag: "@phone" },
  async ({ page }) => {
    await signIn(page);
    const card = page.getByTestId("card-league-standings");
    for (const key of [TEAM_9, MY_TEAM]) {
      const row = page.getByTestId(`standings-row-${key}`);
      for (const id of ["row-rank", "row-record", "row-all-play", "row-per-game", "row-luck"]) {
        await expectInside(row.getByTestId(id), card);
      }
    }
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  }
);

for (const width of [1100, 1280, 1920]) {
  test(
    `both tables keep every column in view on a computer ${width} px wide`,
    { tag: "@desktop" },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await signIn(page);
      const standings = page.getByTestId("card-league-standings");
      const categories = page.getByTestId("card-league-categories");
      await expect(page.getByTestId(/^grid-row-/)).toHaveCount(14);

      await expect(categories.getByRole("columnheader")).toHaveCount(10);
      for (const header of await categories.getByRole("columnheader").all()) {
        await expectInside(header, categories);
      }
      for (const cell of await page.getByTestId(`grid-row-${TEAM_9}`).locator("td").all()) {
        await expectInside(cell, categories);
      }
      const row = page.getByTestId(`standings-row-${TEAM_9}`);
      for (const id of ["row-record", "row-all-play", "row-per-game", "row-luck"]) {
        await expectInside(row.getByTestId(id), standings);
      }
      // Luck is the last column: no empty strip after it (FAN-171), even with a row picked.
      await expect(page.getByRole("row", { selected: true })).toHaveCount(2);
      const [luck, table] = [
        await boxOf(row.getByTestId("row-luck")),
        await boxOf(standings.getByRole("table", { name: "Standings" })),
      ];
      expect(table.x + table.width - (luck.x + luck.width)).toBeLessThan(1);
    }
  );
}
