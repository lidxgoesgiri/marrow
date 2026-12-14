import { expect, type Locator, type Page } from "@playwright/test";

/** Press Tab until `target` has focus. Fails if it is not reachable by keyboard. */
export async function tabTo(page: Page, target: Locator, max = 120) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target, "reachable with the Tab key").toBeFocused();
}

/** A key press with a human-length hold. Radix radio groups select on arrow keys only
 *  while the key is still down, which an instant synthetic press can miss. */
export async function hold(page: Page, key: string) {
  await page.keyboard.down(key);
  await page.waitForTimeout(60);
  await page.keyboard.up(key);
}
