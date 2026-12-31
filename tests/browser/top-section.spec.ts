import type { Locator, Page } from "@playwright/test";
import { boxOf, expect, openScreen, setScenario, signIn, test } from "./support";

/**
 * The top controls of every screen follow one pattern (FAN-244): they start the
 * page, reach both edges of the content, share one height, and end with the ⓘ
 * on the screens that have one.
 */
const CONTROL_HEIGHT = 38;
const GAP = 12;

test.beforeEach(async () => {
  await setScenario("ok");
});

/** Where the page's content starts and ends, inside its padding. */
async function contentArea(page: Page) {
  return page.locator("main").evaluate((main) => {
    const box = main.getBoundingClientRect();
    const style = main.ownerDocument.defaultView?.getComputedStyle(main);
    return {
      top: box.top + Number.parseFloat(style?.paddingTop ?? "0"),
      left: box.left + Number.parseFloat(style?.paddingLeft ?? "0"),
      right: box.right - Number.parseFloat(style?.paddingRight ?? "0"),
    };
  });
}

/** One row of controls: at `top`, from `left` to `right`, each as tall as the rest. */
async function expectRow(
  controls: readonly Locator[],
  area: { top: number; left: number; right: number }
) {
  const boxes = await Promise.all(controls.map(boxOf));
  for (const box of boxes) {
    expect(box.height).toBeCloseTo(CONTROL_HEIGHT, 0);
    expect(box.y).toBeCloseTo(area.top, 0);
  }
  expect(Math.min(...boxes.map((box) => box.x))).toBeCloseTo(area.left, 0);
  expect(Math.max(...boxes.map((box) => box.x + box.width))).toBeCloseTo(area.right, 0);
}

function infoButton(page: Page) {
  return page.getByRole("button", { name: "How to read this" });
}

/** The ⓘ ends the first row, centred on it; the controls beside it stop 8 px before. */
async function expectInfo(page: Page, area: { top: number; left: number; right: number }) {
  const info = await boxOf(infoButton(page));
  expect(info.width).toBe(32);
  expect(info.height).toBe(32);
  expect(info.x + info.width).toBeCloseTo(area.right, 0);
  expect(info.y + info.height / 2).toBeCloseTo(area.top + CONTROL_HEIGHT / 2, 0);
  return { ...area, right: info.x - 8 };
}

async function ready(page: Page) {
  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
}

function group(page: Page, name: string) {
  return page.getByRole("group", { name, exact: true });
}

/** The search box: the label around the field. */
function searchBox(page: Page) {
  return page.locator("label", { has: page.getByRole("searchbox", { name: "Search players" }) });
}

const nextRow = <T extends { top: number }>(area: T): T => ({
  ...area,
  top: area.top + CONTROL_HEIGHT + GAP,
});

test("on a phone every screen starts with full-width rows", { tag: "@phone" }, async ({ page }) => {
  await signIn(page, "a", "Matchup");
  await ready(page);
  const area = await contentArea(page);
  await expectRow([page.getByTestId("matchup-days")], await expectInfo(page, area));
  await expectRow([page.getByTestId("period-stepper")], nextRow(area));
  expect((await boxOf(page.getByTestId("matchup-header"))).y).toBeCloseTo(
    nextRow(nextRow(area)).top,
    0
  );

  await openScreen(page, "Players");
  await ready(page);
  await expect(infoButton(page)).toHaveCount(0);
  await expectRow([searchBox(page), page.getByRole("button", { name: "Filters" })], area);
  await expectRow([group(page, "List")], nextRow(area));
  await expectRow([group(page, "Schedule")], nextRow(nextRow(area)));
  await expectRow([group(page, "Stats")], nextRow(nextRow(nextRow(area))));

  await openScreen(page, "League");
  await ready(page);
  await expectRow([page.getByLabel("Period")], await expectInfo(page, area));
  await expectRow([page.getByTestId("league-view-bar")], nextRow(area));

  await openScreen(page, "Analytics");
  await ready(page);
  await expectRow([page.getByTestId("analytics-views")], await expectInfo(page, area));
});

test(
  "on a desktop every screen starts with full-width rows",
  { tag: "@desktop" },
  async ({ page }) => {
    await signIn(page, "a", "Matchup");
    await ready(page);
    const area = await contentArea(page);
    await expectRow(
      [page.getByTestId("matchup-days"), page.getByTestId("period-stepper")],
      await expectInfo(page, area)
    );
    expect((await boxOf(page.getByTestId("matchup-header"))).y).toBeCloseTo(nextRow(area).top, 0);

    await openScreen(page, "Players");
    await ready(page);
    await expect(infoButton(page)).toHaveCount(0);
    await expectRow([searchBox(page), group(page, "List"), group(page, "Schedule")], area);
    await expectRow(
      [
        group(page, "Position"),
        page.getByLabel("NBA team"),
        page.getByLabel("Games left"),
        page.getByRole("button", { name: "Clear" }),
        group(page, "Stats"),
      ],
      nextRow(area)
    );

    await openScreen(page, "League");
    await ready(page);
    await expectRow([page.getByLabel("Period")], await expectInfo(page, area));

    await openScreen(page, "Analytics");
    await ready(page);
    await expectRow([page.getByTestId("analytics-views")], await expectInfo(page, area));
  }
);

test(
  "at 768px Players keeps its filters and Clear on one row",
  { tag: "@desktop" },
  async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 800 });
    await signIn(page, "a", "Players");
    await ready(page);
    const area = await contentArea(page);
    await expectRow(
      [
        group(page, "Position"),
        page.getByLabel("NBA team"),
        page.getByLabel("Games left"),
        page.getByRole("button", { name: "Clear" }),
      ],
      nextRow(nextRow(area))
    );
  }
);
