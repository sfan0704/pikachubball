import type { Page } from "@playwright/test";
import {
  accessibilityViolations,
  openScreen,
  sidewaysOverflow,
  setScenario,
  signIn,
  useTheme,
  expect,
  test,
} from "./support";

// The app's breakpoints (docs/target-state.md, Responsive layout).
const MD = 768;
const LG = 1100;
const HEIGHT = 800;
const SCREENS = ["Matchup", "Players", "League", "Analytics"] as const;

test.beforeEach(async () => {
  await setScenario("ok");
});

function screenNav(page: Page) {
  return page.getByRole("navigation", { name: "Screens" });
}

/** Where the screen tabs sit: the header's bar, or a bar on the viewport's bottom edge. */
async function navPlacement(page: Page): Promise<"header" | "bottom"> {
  const nav = await screenNav(page).boundingBox();
  const header = await page.getByTestId("app-header").boundingBox();
  if (!nav || !header) {
    throw new Error("the screen tabs or the header are not on the page");
  }
  if (nav.y >= header.y && nav.y + nav.height <= header.y + header.height) {
    return "header";
  }
  expect(nav.y + nav.height).toBe(page.viewportSize()?.height);
  return "bottom";
}

test("the screen tabs move between the bottom bar and the top bar at the md breakpoint, with no reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: MD - 1, height: HEIGHT });
  await signIn(page, "a", "Players");
  const url = page.url();
  await page.evaluate(() => {
    document.documentElement.dataset.notReloaded = "true";
  });
  expect(await navPlacement(page)).toBe("bottom");

  await page.setViewportSize({ width: MD, height: HEIGHT });
  expect(await navPlacement(page)).toBe("header");
  await expect(screenNav(page)).toHaveCount(1);
  await expect(screenNav(page).getByRole("link", { name: "Players" })).toHaveAttribute(
    "aria-current",
    "page"
  );

  await page.setViewportSize({ width: MD - 1, height: HEIGHT });
  expect(await navPlacement(page)).toBe("bottom");
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => document.documentElement.dataset.notReloaded)).toBe("true");
});

/** The horizontal centre line of each part, rounded, so parts on one line share a value. */
async function middles(parts: { boundingBox(): Promise<{ y: number; height: number } | null> }[]) {
  const boxes = await Promise.all(parts.map((part) => part.boundingBox()));
  return boxes.map((box) => (box ? Math.round(box.y + box.height / 2) : Number.NaN));
}

for (const width of [MD, 1280, 1440]) {
  test(
    `at ${width}px the app bar reads league, tabs, theme, Account over a screen line of period and freshness`,
    { tag: "@desktop" },
    async ({ page }) => {
      await page.setViewportSize({ width, height: HEIGHT });
      await signIn(page, "a", "Matchup");
      const header = page.getByTestId("app-header");
      await expect(header.getByTestId("freshness")).toBeVisible();
      const appBar = [
        header.getByRole("heading", { name: "Test League" }),
        screenNav(page).getByRole("link", { name: "Matchup" }),
        screenNav(page).getByRole("link", { name: "Players" }),
        screenNav(page).getByRole("link", { name: "League" }),
        header.getByRole("button", { name: "Switch to dark theme" }),
        header.getByRole("button", { name: "Account" }),
      ];
      const screenLine = [header.getByTestId("header-context"), header.getByTestId("freshness")];
      for (const line of [appBar, screenLine]) {
        const lefts = await Promise.all(line.map(async (part) => (await part.boundingBox())?.x));
        expect(lefts).toEqual([...lefts].sort((a = 0, b = 0) => a - b));
        expect(new Set(await middles(line)).size).toBe(1);
      }
      const [appBarMiddle] = await middles(appBar);
      const [screenLineMiddle] = await middles(screenLine);
      expect(screenLineMiddle).toBeGreaterThan(appBarMiddle ?? Number.POSITIVE_INFINITY);

      const underline = screenNav(page).locator("[aria-current=page] > span").first();
      await expect(underline).toHaveCSS("background-color", "rgb(245, 197, 24)");
      const underlineBox = await underline.boundingBox();
      const contextBox = await header.getByTestId("header-context").boundingBox();
      expect(underlineBox && contextBox && underlineBox.y + underlineBox.height).toBeLessThan(
        contextBox?.y ?? 0
      );
      const main = await page.locator("main").evaluate((element) => {
        const box = element.getBoundingClientRect();
        return {
          width: box.width,
          left: box.left,
          right: element.ownerDocument.documentElement.clientWidth - box.right,
        };
      });
      expect(main.width).toBeLessThanOrEqual(1280);
      expect(main.left).toBe(main.right);
    }
  );
}

for (const width of [MD, 900, 1280]) {
  test(
    `at ${width}px the tabs sit at the same place on every screen, and the league name is whole`,
    { tag: "@desktop" },
    async ({ page }) => {
      await page.setViewportSize({ width, height: HEIGHT });
      await signIn(page, "a", "Matchup");
      const positions = new Set<string>();
      for (const screen of SCREENS) {
        await openScreen(page, screen);
        await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
        const lefts = await screenNav(page)
          .getByRole("link")
          .evaluateAll((links) => links.map((link) => Math.round(link.getBoundingClientRect().x)));
        positions.add(lefts.join(","));
        const name = page.getByTestId("app-header").getByRole("heading", { name: "Test League" });
        expect(
          await name
            .locator("span")
            .first()
            .evaluate((span) => span.scrollWidth <= span.clientWidth)
        ).toBe(true);
      }
      expect(positions.size).toBe(1);
    }
  );
}

test(
  "on a phone the header keeps two rows: league, theme and Account over the period and a one-line freshness",
  { tag: "@phone" },
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: HEIGHT });
    await signIn(page, "a", "Matchup");
    const header = page.getByTestId("app-header");
    for (const screen of SCREENS) {
      await openScreen(page, screen);
      await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
      expect((await header.boundingBox())?.height).toBe(73);
      const freshness = header
        .getByTestId("freshness")
        .or(header.getByTestId("text-freshness"))
        .or(header.getByTestId("text-updated"));
      const [league, account] = await middles([
        header.getByRole("heading", { name: "Test League" }),
        header.getByRole("button", { name: "Account" }),
      ]);
      const [context, fresh] = await middles([
        header.getByTestId("header-context"),
        freshness.first(),
      ]);
      expect(account).toBe(league);
      expect(fresh).toBe(context);
      expect(context).toBeGreaterThan(league ?? Number.POSITIVE_INFINITY);
      const lineHeight = await freshness.first().evaluate((element) => {
        const style = element.ownerDocument.defaultView?.getComputedStyle(element);
        return {
          height: element.getBoundingClientRect().height,
          line: Number.parseFloat(style?.lineHeight ?? "0"),
        };
      });
      expect(lineHeight.height, screen).toBeLessThanOrEqual(lineHeight.line);
    }
  }
);

// It sets every width itself, so it runs once, in the desktop project.
test(
  "no width from 320 to 1920px scrolls the page sideways, on any screen",
  { tag: "@desktop" },
  async ({ page }) => {
    await signIn(page, "a", "Matchup");
    for (const screen of SCREENS) {
      await openScreen(page, screen);
      await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
      for (const width of [320, 390, MD - 1, MD, 900, LG - 1, LG, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: HEIGHT });
        expect(await sidewaysOverflow(page), `${screen} at ${width}px`).toBeLessThanOrEqual(0);
      }
      await page.setViewportSize({ width: 1280, height: HEIGHT });
    }
  }
);

for (const width of [390, MD, 1280]) {
  test(`at ${width}px Matchup's sticky block stays flush under the header`, async ({ page }) => {
    await page.setViewportSize({ width, height: HEIGHT });
    await signIn(page, "a", "Matchup");
    await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
    const headerBox = await page.getByTestId("app-header").boundingBox();
    await page.mouse.wheel(0, 600);
    await expect
      .poll(async () => (await page.getByTestId("matchup-top").boundingBox())?.y)
      .toBe(headerBox && headerBox.y + headerBox.height);
  });
}

test("keyboard reaches the tabs in order, with a focus ring, and the current tab is announced", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: HEIGHT });
  await signIn(page, "a", "Matchup");
  const tabs = screenNav(page).getByRole("link");
  await expect(tabs).toHaveText(["Matchup", "Players", "League", "Analytics"]);

  await tabs.first().focus();
  for (const name of ["Players", "League"]) {
    await page.keyboard.press("Tab");
    const focused = screenNav(page).getByRole("link", { name });
    await expect(focused).toBeFocused();
    expect(
      await focused.evaluate(
        (link) => link.ownerDocument.defaultView?.getComputedStyle(link).boxShadow
      )
    ).toMatch(/rgb.* 0px 0px 0px 2px/);
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/league/);
  await expect(screenNav(page).getByRole("link", { name: "League" })).toHaveAttribute(
    "aria-current",
    "page"
  );
  await expect(screenNav(page).locator("[aria-current]")).toHaveCount(1);
});

// 1280 is covered by accessibility.spec.ts in the desktop project.
for (const width of [900]) {
  for (const theme of ["light", "dark"] as const) {
    test(`at ${width}px every screen has no WCAG 2.1 AA violations (${theme})`, async ({
      page,
    }) => {
      await useTheme(page, theme);
      await page.setViewportSize({ width, height: HEIGHT });
      await signIn(page, "a", "Matchup");
      for (const screen of SCREENS) {
        await openScreen(page, screen);
        await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
        expect(await accessibilityViolations(page), screen).toEqual([]);
      }
    });
  }
}
