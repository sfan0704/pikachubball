import type { Locator, Page } from "@playwright/test";
import {
  LEAGUE,
  accessibilityViolations,
  expect,
  openAccount,
  signIn,
  test,
  useTheme,
} from "./support";

// FAN-210: the owner's console. Manager B is the local admin (the seed adds
// the runbook's row); Manager A is a plain user, who never sees it.

/** Opens Account → Admin as the admin. */
async function openConsole(page: Page): Promise<void> {
  await signIn(page, "b", "Matchup");
  await (await openAccount(page)).getByRole("menuitem", { name: "Admin" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByTestId("header-context")).toHaveText("Admin");
}

/** Manager A's row in People, at either width. */
function managerA(page: Page): Locator {
  return page.getByTestId("person-row").filter({ hasText: "manager-a@example.test" });
}

/** Grants Manager A the agent tools with no end, from the ticked row. */
async function grantManagerA(page: Page): Promise<void> {
  await page.getByRole("checkbox", { name: "Select Manager A" }).check();
  await page.getByRole("button", { name: "Grant agent tools" }).click();
  const dialog = page.getByRole("dialog", { name: "Grant agent tools to 1 person" });
  await expect(dialog.getByRole("radio", { name: /End of season/ })).toBeChecked();
  // No end: the season's default date is real time in the database, which this test can't fix.
  await dialog.getByRole("radio", { name: "No end" }).check();
  await dialog.getByLabel("Note (optional)").fill("Browser test");
  await dialog.getByRole("button", { name: "Grant" }).click();
  await expect(dialog).toBeHidden();
  await expect(managerA(page).getByTestId("access-badge")).toHaveText("Active");
}

/** Revokes Manager A, through the row's sheet on a phone or the Revoke button from md. */
async function revokeManagerA(page: Page, phone: boolean): Promise<void> {
  if (phone) {
    await managerA(page)
      .getByRole("button", { name: /^Manager A/ })
      .click();
    await page
      .getByRole("dialog", { name: "Manager A" })
      .getByRole("button", { name: "Revoke access" })
      .click();
  } else {
    await page.getByRole("button", { name: "Revoke Manager A" }).click();
  }
  const confirm = page.getByRole("alertdialog", { name: "Revoke agent tools for Manager A?" });
  await confirm.getByRole("button", { name: "Revoke" }).click();
  await expect(confirm).toBeHidden();
  await expect(managerA(page).getByTestId("access-badge")).toHaveCount(0);
}

for (const theme of ["light", "dark"] as const) {
  test(`the admin grants and revokes agent tools (${theme})`, async ({ page }, testInfo) => {
    const phone = testInfo.project.name === "mobile";
    await useTheme(page, theme);
    await openConsole(page);
    await expect(managerA(page)).toContainText("Manager A");
    expect(await accessibilityViolations(page)).toEqual([]);

    await grantManagerA(page);
    expect(await accessibilityViolations(page)).toEqual([]);

    await revokeManagerA(page, phone);

    await page.getByRole("link", { name: "Activity" }).click();
    await expect(page).toHaveURL(/\/admin\/activity$/);
    const latest = page.getByTestId("activity-list").getByRole("listitem");
    await expect(latest.nth(0)).toContainText("Revoked · Manager A");
    await expect(latest.nth(1)).toContainText("Granted · Manager A");
    await expect(latest.nth(1)).toContainText("ends never");
    expect(await accessibilityViolations(page)).toEqual([]);
  });
}

test("the league picker keeps the admin's league mates, with their nickname", async ({ page }) => {
  await openConsole(page);
  await page.getByTestId("admin-league-picker").selectOption(LEAGUE);

  await expect(page).toHaveURL(new RegExp(`/admin\\?league=${LEAGUE.replaceAll(".", "\\.")}$`));
  await expect(page.getByTestId("person-row")).toHaveCount(2);
  await expect(managerA(page)).toContainText("Manager 11");
});

test("anyone else has no Admin item, and the console is not found", async ({ page }) => {
  await signIn(page, "a", "Matchup");
  await expect((await openAccount(page)).getByRole("menuitem", { name: "Admin" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  const api = await page.request.get("/api/admin/people");
  expect(api.status()).toBe(404);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();
});
