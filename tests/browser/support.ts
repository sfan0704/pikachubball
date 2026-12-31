import AxeBuilder from "@axe-core/playwright";
import {
  test as base,
  expect,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "@playwright/test";

export { expect };

/** The browser tests' fixed moment (tests/browser/fixed-time.mts); playwright.config.mts sets it. */
function testTime(): string {
  const time = process.env.E2E_FIXED_TIME;
  if (!time) {
    throw new Error("E2E_FIXED_TIME is unset; run the browser tests through playwright.config.mts");
  }
  return time;
}

/**
 * Every browser test, at the moment the server's clock is fixed to (the page's
 * clock starts there and runs on), with the page's console errors, uncaught exceptions and
 * failed or 5xx requests attached as "browser-errors" when there are any. Only
 * the message, method, path and status are kept: never headers, cookies or bodies.
 */
export const test = base.extend<{ fixedTime: void; browserErrors: void }>({
  fixedTime: [
    async ({ page }, use) => {
      await page.clock.install({ time: testTime() });
      await use();
    },
    { auto: true },
  ],
  browserErrors: [
    async ({ page }, use, testInfo) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(`console: ${message.text()}`);
      });
      page.on("pageerror", (error) => errors.push(`exception: ${error.message}`));
      page.on("requestfailed", (request) =>
        errors.push(`request failed: ${request.method()} ${new URL(request.url()).pathname}`)
      );
      page.on("response", (response) => {
        if (response.status() >= 500) {
          const request = response.request();
          errors.push(
            `HTTP ${response.status()}: ${request.method()} ${new URL(response.url()).pathname}`
          );
        }
      });
      await use();
      if (errors.length > 0) {
        await testInfo.attach("browser-errors", {
          body: errors.join("\n"),
          contentType: "text/plain",
        });
      }
    },
    { auto: true },
  ],
});

/** A second page in a new context, its clock set like every test's page. */
export async function newPageAtTestTime(
  browser: Browser,
  options: BrowserContextOptions
): Promise<Page> {
  const page = await browser.newPage(options);
  await page.clock.install({ time: testTime() });
  return page;
}

export const LEAGUE = "466.l.100000";
export const MY_TEAM = `${LEAGUE}.t.11`;

/** This workspace's stand-in; playwright.config.mts sets the port. */
function standIn(): string {
  const port = process.env.E2E_STANDIN_PORT;
  if (!port) {
    throw new Error(
      "E2E_STANDIN_PORT is unset; run the browser tests through playwright.config.mts"
    );
  }
  return `http://127.0.0.1:${port}`;
}

/** The daily-stats screens, as the screen navigation names them. */
export type ScreenName = "Matchup" | "Players" | "League" | "Analytics";

/** Opens a screen from the screen navigation. */
export async function openScreen(page: Page, screen: ScreenName): Promise<void> {
  const nav = page.getByRole("navigation", { name: "Screens" });
  await nav.getByRole("link", { name: screen }).click();
  await expect(nav.getByRole("link", { name: screen })).toHaveAttribute("aria-current", "page");
}

/**
 * Signs in as a seeded manager through the local-only shortcut. A new visit
 * opens on Matchup; most flows then go to the League screen and its rankings.
 */
export async function signIn(
  page: Page,
  user: "a" | "b" = "a",
  screen: ScreenName = "League"
): Promise<void> {
  await page.goto(`/api/dev/login?user=${user}`);
  await expect(page.getByRole("heading", { name: "Test League" })).toBeVisible();
  await expect(page).toHaveURL(/\/matchup\/today$/);
  if (screen !== "Matchup") {
    await openScreen(page, screen);
  }
}

/**
 * Tells the Yahoo stand-in how to answer from now on, and which league shape
 * to serve: the recorded standard league unless "12x10" is asked for.
 */
export async function setScenario(
  scenario: string,
  times?: number,
  league: "standard" | "12x10" = "standard"
): Promise<void> {
  const response = await fetch(`${standIn()}/__scenario`, {
    method: "POST",
    body: JSON.stringify({ scenario, times, league }),
  });
  expect(response.ok).toBe(true);
}

/** Opens the Account menu from the header and returns it. */
export async function openAccount(page: Page): Promise<Locator> {
  await page.getByRole("banner").getByRole("button", { name: "Account" }).click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(menu).toBeVisible();
  return menu;
}

/** Makes the page start in the given theme. */
export async function useTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
}

/** The WCAG 2.1 A and AA problems axe finds on the page as it is now, colour contrast included. */
export async function accessibilityViolations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return result.violations.map((violation) => {
    const examples = violation.nodes
      .slice(0, 3)
      .map((node) => `${node.target.join(" ")} ${node.any[0]?.message ?? ""}`.trim());
    return `${violation.id} (${violation.nodes.length}): ${violation.help}\n    ${examples.join("\n    ")}`;
  });
}

/** How far the page reaches past the window sideways; 0 or less when nothing scrolls sideways. */
export async function sidewaysOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** Collects the league API paths the page asks for from now on, with their queries. */
export function recordApiCalls(page: Page): Set<string> {
  const calls = new Set<string>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/leagues/")) {
      calls.add(`${url.pathname}${url.search}`);
    }
  });
  return calls;
}

/** The element's box on the page; fails the test when it has none. */
export async function boxOf(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) {
    throw new Error(`${locator.toString()} is not on the page`);
  }
  return found;
}

/** The opponent Matchup shows: the team in the second player column. */
export async function shownOpponentKey(page: Page): Promise<string> {
  const column = page.getByTestId(/^column-/).nth(1);
  const testId = await column.getAttribute("data-testid");
  if (testId === null) {
    throw new Error("Matchup shows no opponent column.");
  }
  return testId.replace(/^column-/, "");
}

/** Picks a team by name in Matchup's opponent control; the list closes on picking. */
export async function pickOpponent(page: Page, teamName: string): Promise<void> {
  await page.getByTestId("opponent-button").click();
  const list = page.getByRole("dialog", { name: "Compare with" });
  await list.getByRole("button", { name: new RegExp(`^${teamName}\\b`) }).click();
  await expect(list).toHaveCount(0);
}
