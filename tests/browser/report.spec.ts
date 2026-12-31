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
 * Report (FAN-229): the daily report for the league and team in the URL. The
 * main flow runs against the server and the Yahoo stand-in; the findings the
 * stand-in's games don't have come from a made-up report.
 */
const REPORT_URL = `/leagues/${LEAGUE}/teams/${MY_TEAM}/report`;

test.beforeEach(async () => {
  await setScenario("ok");
});

const card = (page: Page, name: string) => page.getByRole("region", { name });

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

async function punt(page: Page, ...names: string[]): Promise<void> {
  await page.getByTestId("punts-button").click();
  const picker = page.getByRole("dialog", { name: "Your punts" });
  for (const name of names) {
    await picker.getByRole("button", { name, exact: true }).click();
  }
  await picker.getByRole("button", { name: /^Punt / }).click();
  await expect(picker).toHaveCount(0);
}

test("opens from the tabs, ranks pickups once punts are chosen, and saves them to the account", async ({
  page,
  browser,
  baseURL,
}) => {
  // The account keeps its punts from one run to the next, so the first visit is made up.
  await page.route("**/punts", (route) => route.fulfill({ json: { statIds: null } }), { times: 1 });
  await signIn(page, "a", "Matchup");
  await openScreen(page, "Report");
  await expect(page).toHaveURL(new RegExp(`${REPORT_URL}$`));
  await expect(card(page, "Score")).toBeVisible();
  await expect(card(page, "Pickups").getByText("Choose your punts")).toBeVisible();
  await expect(page.getByTestId("pickups")).toHaveCount(0);

  await punt(page, "FG%", "TO");
  await expect(page.getByTestId("punts-button")).toHaveText("Punting FG%, TO");
  await expect(page.getByTestId("pickups").getByRole("listitem").first()).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("punts-button")).toHaveText("Punting FG%, TO");
  await expect(page.getByTestId("pickups")).toBeVisible();

  const otherDevice = await newPageAtTestTime(browser, { baseURL });
  await signIn(otherDevice, "a", "Matchup");
  await openScreen(otherDevice, "Report");
  await expect(otherDevice.getByTestId("punts-button")).toHaveText("Punting FG%, TO");
  await otherDevice.close();

  await card(page, "Pickups").getByRole("button", { name: "Hold" }).click();
  await page.getByRole("button", { name: /^Show all \d+$/ }).click();
  await expect(page.getByRole("button", { name: /^Show all/ })).toHaveCount(0);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
});

test("My players and Opponent are URLs, and a player opens with what was checked", async ({
  page,
}, testInfo) => {
  await signIn(page, "a", "Matchup");
  await openScreen(page, "Report");
  const bar = page.getByRole("navigation", { name: "Report section" });
  await bar.getByRole("link", { name: "My players" }).click();
  await expect(page).toHaveURL(new RegExp(`${REPORT_URL}/players$`));

  const second = page.getByTestId("report-players").getByRole("listitem").nth(1);
  const name = await second.getByRole("button").innerText();
  await second.getByRole("button").click();
  const details =
    testInfo.project.name === "desktop"
      ? page.getByTestId("report-panel")
      : page.getByRole("dialog", { name });
  await expect(details.getByRole("heading", { name })).toBeVisible();
  await expect(details.getByTestId("report-checks").getByRole("listitem")).toHaveCount(6);
  await page.keyboard.press("Escape");

  await bar.getByRole("link", { name: "Opponent" }).click();
  await expect(page).toHaveURL(new RegExp(`${REPORT_URL}/opponent$`));
  await expect(page.getByTestId("report-players")).toBeVisible();
  await page.reload();
  await expect(bar.getByRole("link", { name: "Opponent" })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(bar.getByRole("link", { name: "My players" })).toHaveAttribute(
    "aria-current",
    "page"
  );
});

test("is one column under the top bar on a tablet", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await useMadeUpReport(page);
  await signIn(page, "a", "Matchup");
  await openScreen(page, "Report");
  const [pace, pickups] = await Promise.all([
    card(page, "Category pace").boundingBox(),
    card(page, "Pickups").boundingBox(),
  ]);
  expect(pace?.x).toBe(pickups?.x);
  expect(pace?.width).toBe(pickups?.width);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
});

for (const theme of ["light", "dark"] as const) {
  test(`has no WCAG 2.1 AA violations in any section (${theme})`, async ({ page }, testInfo) => {
    await useTheme(page, theme);
    await useMadeUpReport(page);
    await signIn(page, "a", "Matchup");
    await openScreen(page, "Report");
    await expect(card(page, "Pickups").getByText("Choose your punts")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.getByTestId("punts-button").click();
    await expect(page.getByRole("dialog", { name: "Your punts" })).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await page.keyboard.press("Escape");

    await punt(page, "FG%", "TO");
    await expect(page.getByTestId("pickups")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.goto(`${REPORT_URL}/players`);
    await expect(page.getByTestId("report-players")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    if (testInfo.project.name !== "desktop") {
      await page.getByRole("button", { name: "Blake Knoll" }).click();
      await expect(page.getByRole("dialog", { name: "Blake Knoll" })).toBeVisible();
      expect(await accessibilityViolations(page)).toEqual([]);
    }
  });
}
