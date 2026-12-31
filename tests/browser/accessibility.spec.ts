import {
  LEAGUE,
  MY_TEAM,
  accessibilityViolations,
  openAccount,
  openScreen,
  setScenario,
  signIn,
  useTheme,
  expect,
  test,
} from "./support";

test.beforeEach(async () => {
  await setScenario("ok");
});

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} theme`, () => {
    test("League has no WCAG 2.1 AA violations", async ({ page }) => {
      await useTheme(page, theme);
      await signIn(page);
      await page.getByLabel("Period").selectOption("1");
      await expect(page.getByTestId(/^row-ranking-/)).toHaveCount(14);
      await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("Account has no WCAG 2.1 AA violations", async ({ page }) => {
      await useTheme(page, theme);
      await signIn(page);
      await openAccount(page);
      expect(await accessibilityViolations(page)).toEqual([]);

      await page.getByRole("menuitem", { name: "Delete my data" }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    for (const day of ["today", "day/2026-11-05", "week", "week/4"] as const) {
      test(`Matchup ${day} has no WCAG 2.1 AA violations`, async ({ page }) => {
        await useTheme(page, theme);
        await signIn(page, "a", "Matchup");
        await page.goto(`/leagues/${LEAGUE}/teams/${MY_TEAM}/matchup/${day}`);
        await expect(page.getByTestId(`column-${MY_TEAM}`)).toBeVisible();
        await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test("Matchup's day and opponent pickers have no WCAG 2.1 AA violations", async ({ page }) => {
      await useTheme(page, theme);
      await signIn(page, "a", "Matchup");
      await page.getByTestId("period-label").click();
      await expect(page.getByRole("dialog", { name: "Go to a day or week" })).toBeVisible();
      expect(await accessibilityViolations(page)).toEqual([]);
      await page.keyboard.press("Escape");

      await page.getByTestId("opponent-button").click();
      await expect(page.getByRole("dialog", { name: "Compare with" })).toBeVisible();
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("the missing-page screen has no WCAG 2.1 AA violations", async ({ page }) => {
      await useTheme(page, theme);
      await page.goto("/nope");
      await expect(page.getByRole("link", { name: "Go to Matchup" })).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("Players has no WCAG 2.1 AA violations", async ({ page }) => {
      await useTheme(page, theme);
      await signIn(page, "a", "Matchup");
      await openScreen(page, "Players");
      await expect(page.getByTestId("players-list")).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  });
}

test("the check fails on an accessibility problem", async ({ page }) => {
  await signIn(page);
  await page.evaluate(() => {
    const unnamed = document.createElement("button");
    document.body.append(unnamed);
  });

  const violations = await accessibilityViolations(page);

  expect(violations.join("\n")).toContain("button-name");
});
