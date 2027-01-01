import type { Page } from "@playwright/test";
import { buildActionsReport, buildPlayersReport } from "../support/daily-report";
import {
  accessibilityViolations,
  LEAGUE,
  MY_TEAM,
  newPageAtTestTime,
  openScreen,
  setScenario,
  sidewaysOverflow,
  signIn,
  useTheme,
  expect,
  test,
} from "./support";

/**
 * Analytics (FAN-229): the daily report for the league and team in the URL. The
 * main flow runs against the server and the Yahoo stand-in; the findings the
 * stand-in's games don't have come from a made-up report.
 */
const ANALYTICS_URL = `/leagues/${LEAGUE}/teams/${MY_TEAM}/analytics`;

test.beforeEach(async () => {
  await setScenario("ok");
});

const card = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** Answers the report requests with the made-up report. */
async function useMadeUpReport(page: Page): Promise<void> {
  await page.route("**/report/actions*", (route) => route.fulfill({ json: buildActionsReport() }));
  await page.route("**/report/*_players", (route) => route.fulfill({ json: buildPlayersReport() }));
  // Never chosen until this test chooses: the account's punts outlive a test.
  let statIds: readonly string[] | null = null;
  await page.route("**/punts", async (route) => {
    if (route.request().method() === "PUT") {
      ({ statIds } = route.request().postDataJSON() as { statIds: string[] });
    }
    await route.fulfill({ json: { statIds } });
  });
}

/** Opens Analytics' other view from its bar. */
async function openWeekly(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Weekly outlook" }).click();
  await expect(page).toHaveURL(new RegExp(`${ANALYTICS_URL}/weekly$`));
}

async function punt(page: Page, ...names: string[]): Promise<void> {
  await page.getByTestId("punts-button").click();
  const picker = page.getByRole("dialog", { name: "Your punts" });
  for (const name of names) {
    await picker.getByRole("button", { name, exact: true }).click();
  }
  await picker.getByRole("button", { name: /^Punt / }).click();
  await expect(picker).toHaveCount(0);
}

test("opens from the tabs, sorts the available players once punts are chosen, and saves them to the account", async ({
  page,
  browser,
  baseURL,
}) => {
  // The account keeps its punts from one run to the next, so the first visit is made up.
  await page.route("**/punts", (route) => route.fulfill({ json: { statIds: null } }), { times: 1 });
  await signIn(page, "a", "Matchup");
  await openScreen(page, "Analytics");
  await expect(page).toHaveURL(new RegExp(`${ANALYTICS_URL}$`));
  await expect(card(page, "You")).toBeVisible();
  await openWeekly(page);
  await expect(card(page, "Available players").getByText("Choose your punts")).toBeVisible();
  await expect(page.getByTestId("available-players")).toHaveCount(0);

  await punt(page, "FG%", "TO");
  await expect(page.getByTestId("punts-button")).toHaveText("Punting FG%, TO");
  // One starter's stats can't be read in this league, so this week has no order and says so.
  const pickups = card(page, "Available players");
  await expect(pickups.getByText("No forecast.")).toBeVisible();
  await pickups.getByRole("button", { name: "Rest of season" }).click();
  await expect(page.getByTestId("available-players").getByRole("row").first()).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("punts-button")).toHaveText("Punting FG%, TO");

  const otherDevice = await newPageAtTestTime(browser, { baseURL });
  await signIn(otherDevice, "a", "Matchup");
  await openScreen(otherDevice, "Analytics");
  await openWeekly(otherDevice);
  await expect(otherDevice.getByTestId("punts-button")).toHaveText("Punting FG%, TO");
  await otherDevice.close();

  await card(page, "Available players").getByRole("button", { name: "Rest of season" }).click();
  await page.getByRole("button", { name: /^Show all \d+$/ }).click();
  await expect(page.getByRole("button", { name: /^Show all/ })).toHaveCount(0);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
});

test("opens a player with what was checked, and returns to the page", async ({ page }) => {
  await useMadeUpReport(page);
  await signIn(page, "a", "Matchup");
  await openScreen(page, "Analytics");
  const name = page.getByTestId("last-night-mine").getByRole("button", { name: /Casey Knoll/ });
  await name.click();
  const details = page.getByRole("dialog", { name: "Casey Knoll" });
  await expect(details.getByTestId("report-checks").getByRole("listitem")).toHaveCount(6);
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(name).toBeFocused();
});

for (const width of [390, 1280]) {
  test(`opens what adds bring and a player's plan from the keyboard at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await useMadeUpReport(page);
    await signIn(page, "a", "Matchup");
    await openScreen(page, "Analytics");
    await openWeekly(page);
    await punt(page, "FG%", "TO");

    const summary = page.getByTestId("adds-summary");
    await expect(summary.getByRole("table")).toBeHidden();
    await summary.locator("summary").press("Enter");
    await expect(summary.getByRole("table")).toBeVisible();

    const name = page.getByTestId("available-players").getByRole("button", { name: /Rivers 2$/ });
    await name.press("Enter");
    const details = page.getByRole("dialog", { name: "Quinn Rivers 2" });
    await expect(details.getByText("Thu Wait")).toBeVisible();
    await expect(details.getByTestId("pickup-chances")).toBeInViewport();
    expect(await accessibilityViolations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await expect(name).toBeFocused();
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  });
}

test("is one column under the top bar on a tablet", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await useMadeUpReport(page);
  await signIn(page, "a", "Matchup");
  await openScreen(page, "Analytics");
  const [mine, theirs] = await Promise.all([
    page.getByTestId("last-night-mine").boundingBox(),
    page.getByTestId("last-night-theirs").boundingBox(),
  ]);
  expect(mine?.x).toBe(theirs?.x);
  expect(mine?.width).toBe(theirs?.width);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  await openWeekly(page);
  await expect(card(page, "Available players")).toBeVisible();
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
});

/** Opens the view's ⓘ, checks it and closes it. */
async function checkInfo(page: Page): Promise<void> {
  await page.getByRole("button", { name: "How to read this" }).click();
  await expect(page.getByRole("dialog", { name: /^How to read/ })).toBeVisible();
  expect(await accessibilityViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: /^How to read/ })).toHaveCount(0);
}

test("scrolls the stats sideways under fixed names on a phone, with an arrow to what is off screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await useMadeUpReport(page);
  await signIn(page, "a", "Matchup");
  await openScreen(page, "Analytics");
  const table = page.getByTestId("last-night-mine");
  const name = table.getByRole("button", { name: /Blake Knoll/ });
  const before = await name.boundingBox();
  await expect(table.getByRole("columnheader", { name: "TO" })).not.toBeInViewport();

  await table.getByTestId("more-right").first().click();
  await expect(table.getByRole("columnheader", { name: "TO" })).toBeInViewport();
  expect((await name.boundingBox())?.x).toBe(before?.x);
  await expect(table.getByTestId("more-right")).toHaveCount(0);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
});

for (const theme of ["light", "dark"] as const) {
  test(`has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
    await useTheme(page, theme);
    await useMadeUpReport(page);
    await signIn(page, "a", "Matchup");
    await openScreen(page, "Analytics");
    await page
      .getByTestId("last-night-mine")
      .getByRole("button", { name: /Blake Knoll/ })
      .click();
    await expect(page.getByRole("dialog", { name: "Blake Knoll" })).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await accessibilityViolations(page)).toEqual([]);
    await checkInfo(page);

    await openWeekly(page);
    await expect(card(page, "Available players").getByText("Choose your punts")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.getByTestId("punts-button").click();
    await expect(page.getByRole("dialog", { name: "Your punts" })).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await page.keyboard.press("Escape");

    await punt(page, "FG%", "TO");
    await expect(page.getByTestId("available-players")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await checkInfo(page);
  });
}
