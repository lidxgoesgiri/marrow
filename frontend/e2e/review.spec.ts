import { expect, test } from "@playwright/test";

test("opening a sample twice keeps one saved session, and the wipe erases it", async ({ page }) => {
  for (let i = 0; i < 2; i++) {
    await page.goto("/studio?persona=maya");
    await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  }
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: "Saved sessions (1)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Coming up \(2\)/ })).toBeVisible();

  await page.getByRole("button", { name: "Clear shared device" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Erase 1 saved session from this browser?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Erase device data" }).click();
  await expect(page.getByText("No review reminders yet.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("marrow.")))).toEqual([]);
});
