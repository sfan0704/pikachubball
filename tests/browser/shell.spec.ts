import {
  accessibilityViolations,
  openAccount,
  openScreen,
  sidewaysOverflow,
  setScenario,
  signIn,
  useTheme,
  expect,
  test,
} from "./support";

test.beforeEach(async () => {
  await setScenario("ok");
});

test("every screen sits in the mockup's shell: header with league, period and freshness, and the screen tabs", async ({
  page,
}, testInfo) => {
  await signIn(page, "a", "Matchup");
  const header = page.getByTestId("app-header");
  const nav = page.getByRole("navigation", { name: "Screens" });

  await expect(header.getByRole("heading", { name: "Test League" })).toBeVisible();
  await expect(header.getByTestId("header-context")).toHaveText(/^Week \d+ · /);
  await expect(header.getByTestId("freshness")).toBeVisible();
  if (testInfo.project.name === "mobile") {
    const navBox = await nav.boundingBox();
    const viewport = page.viewportSize();
    expect(navBox && viewport && navBox.y + navBox.height).toBe(viewport?.height);
  } else {
    await expect(header.getByRole("navigation", { name: "Screens" })).toBeVisible();
  }

  await openScreen(page, "Players");
  await expect(header.getByTestId("text-freshness")).toBeVisible();

  await openScreen(page, "League");
  await expect(header.getByTestId("text-updated")).toBeVisible();
  await expect(header.getByTestId("header-context")).toHaveText("Season totals");
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);

  await page.reload();
  await expect(nav.getByRole("link", { name: "League" })).toHaveAttribute("aria-current", "page");
});

test("the theme switch sits in the header, and Account is a small menu with sign-out", async ({
  page,
}) => {
  await signIn(page);
  const header = page.getByRole("banner");

  await header.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await header.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);

  const menu = await openAccount(page);
  // Manager A has no agent access, so no Agents (FAN-211); agents.spec.ts covers it with access.
  await expect(menu.getByRole("menuitem")).toHaveText(["Sign out", "Delete my data"]);
  await expect(menu.getByRole("button", { name: /theme/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await (await openAccount(page)).getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth$/);
});

for (const theme of ["light", "dark"] as const) {
  test(`the shell has no WCAG 2.1 AA violations (${theme})`, async ({ page }) => {
    await useTheme(page, theme);
    await signIn(page, "a", "Matchup");
    await expect(page.getByTestId("app-header").getByTestId("freshness")).toBeVisible();

    expect(await accessibilityViolations(page)).toEqual([]);
  });
}

test("a missing page links to Matchup, or to sign-in for a signed-out visitor", async ({
  page,
}) => {
  await page.goto("/nope");
  await page.getByRole("link", { name: "Go to Matchup" }).click();
  await expect(page).toHaveURL(/\/auth$/);

  await signIn(page, "a", "Matchup");
  await page.goto("/nope");
  await page.getByRole("link", { name: "Go to Matchup" }).click();
  await expect(page).toHaveURL(/\/matchup\/today$/);
});
