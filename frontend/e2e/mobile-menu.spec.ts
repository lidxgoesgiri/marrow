import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("phones get a one-row header with the pages behind a menu button", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/studio");
  const header = page.locator("header");
  expect((await header.boundingBox())!.height).toBeLessThan(80);
  await expect(header.getByRole("navigation", { name: "Main" })).toBeHidden();

  const menu = page.getByRole("button", { name: "Menu" });
  await menu.click();
  const dialog = page.getByRole("dialog", { name: "Menu" });
  await expect(dialog.getByRole("link")).toHaveCount(3);
  await expect(dialog.getByRole("link", { name: "Studio" })).toHaveAttribute("aria-current", "page");
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  await dialog.getByRole("link", { name: /^Review/ }).click();
  await expect(page).toHaveURL(/\/review$/);
  await expect(dialog).toBeHidden();

  await menu.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(menu).toBeFocused();
});

test("wider screens keep the links in the header and no menu button", async ({ page }) => {
  await page.goto("/studio");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
});
