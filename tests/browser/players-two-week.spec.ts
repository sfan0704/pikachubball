import type { Locator, Page } from "@playwright/test";
import { boxOf, setScenario, sidewaysOverflow, signIn, expect, test } from "./support";

/**
 * A league whose scoring week runs two weeks (FAN-164): each Players card's
 * strip has fourteen days, which once pushed rostered % past the card and
 * made the whole page scroll sideways on a phone.
 */

const TWO_WEEKS = 14;

test.beforeEach(async ({ page }) => {
  await setScenario("ok");
  // Only the weeks get longer; the schedule and every player still come from the stand-in.
  await page.route(/\/api\/leagues\/[^/]+\/weeks(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { weeks: { start: string; end: string }[] };
    for (const week of body.weeks) {
      const end = new Date(`${week.end}T12:00:00Z`);
      end.setUTCDate(end.getUTCDate() + TWO_WEEKS / 2);
      week.end = end.toISOString().slice(0, 10);
    }
    await route.fulfill({ response, json: body });
  });
});

function cards(page: Page): Locator {
  return page.getByTestId("players-list").getByRole("listitem");
}

async function openPlayers(page: Page): Promise<void> {
  await signIn(page, "a", "Players");
  await expect(cards(page)).toHaveCount(25);
  await expect(cards(page).first().getByTestId("week-strip").locator("> span")).toHaveCount(
    TWO_WEEKS
  );
}

/** Fails unless the element sits wholly inside the outer one, left to right. */
async function expectInside(element: Locator, outer: Locator): Promise<void> {
  const [box, around] = [await boxOf(element), await boxOf(outer)];
  expect(box.x).toBeGreaterThanOrEqual(around.x);
  expect(box.x + box.width).toBeLessThanOrEqual(around.x + around.width + 0.5);
}

/** Fails if the element's text is cut short instead of shown in full. */
async function expectWhole(element: Locator): Promise<void> {
  expect(await element.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    0
  );
}

/** Every day's width in the card's strip. */
async function dayWidths(card: Locator): Promise<number[]> {
  return card
    .getByTestId("week-strip")
    .locator("> span")
    .evaluateAll((days) => days.map((day) => day.getBoundingClientRect().width));
}

for (const width of [390, 360, 320]) {
  test(
    `a two-week strip, games left and rostered % fit the card at ${width}px`,
    { tag: "@phone" },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openPlayers(page);
      for (const card of (await cards(page).all()).slice(0, 5)) {
        for (const part of ["week-strip", "games-left", "rostered"]) {
          await expectInside(card.getByTestId(part), card);
        }
        await expectWhole(card.getByTestId("games-left"));
        await expectWhole(card.getByTestId("rostered"));
        // Rostered % wraps under the strip and keeps to the card's right edge.
        const [strip, rostered] = [
          await boxOf(card.getByTestId("week-strip")),
          await boxOf(card.getByTestId("rostered")),
        ];
        expect(rostered.y).toBeGreaterThanOrEqual(strip.y + strip.height);
        const [cardBox, padding] = [
          await boxOf(card),
          await card.evaluate((node) => parseFloat(window.getComputedStyle(node).paddingRight)),
        ];
        expect(cardBox.x + cardBox.width - padding - (rostered.x + rostered.width)).toBeLessThan(2);
      }
      expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
    }
  );
}

test(
  "every day keeps its full width where the card has room",
  { tag: "@phone" },
  async ({ page }) => {
    await openPlayers(page);
    expect(new Set(await dayWidths(cards(page).first()))).toEqual(new Set([17]));
  }
);

test(
  "the table's week column widens to fit a two-week strip",
  { tag: "@desktop" },
  async ({ page }) => {
    await openPlayers(page);
    for (const card of (await cards(page).all()).slice(0, 5)) {
      expect(new Set(await dayWidths(card))).toEqual(new Set([17]));
      const [strip, rostered] = [
        await boxOf(card.getByTestId("week-strip")),
        await boxOf(card.getByTestId("rostered")),
      ];
      expect(rostered.x).toBeGreaterThanOrEqual(strip.x + strip.width);
      await expectWhole(card.getByTestId("rostered"));
    }
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  }
);
