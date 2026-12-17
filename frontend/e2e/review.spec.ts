import { expect, test } from "@playwright/test";

test("a sample is saved only when asked, once, and the wipe erases it", async ({ page }) => {
  await page.goto("/studio?persona=sam");
  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  await page.goto("/review");
  await expect(page.getByText("No review reminders yet.", { exact: false })).toBeVisible();

  await page.goto("/studio?persona=maya");
  await page.getByRole("button", { name: "Save to my review queue" }).click();
  await expect(page.getByRole("link", { name: "Open your review queue" })).toBeFocused();
  // Opening the same sample again adds nothing.
  await page.goto("/studio?persona=maya");
  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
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

test("opening the samples saves nothing, an own session is saved, and the wipe erases it", async ({ page }) => {
  for (const persona of ["maya", "budi", "sam"]) {
    await page.goto(`/studio?persona=${persona}`);
    await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  }
  await page.goto("/review");
  await expect(page.getByText("No review reminders yet.", { exact: false })).toBeVisible();

  await page.goto("/studio");
  await page.getByRole("radio", { name: /Cellular respiration/ }).check();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  await page.getByRole("button", { name: /Load a sample recall/ }).click();
  await page.getByRole("button", { name: "Next: rate your confidence" }).click();
  await page.getByRole("button", { name: "I don’t know (50%)" }).click();
  await page.getByRole("button", { name: "Check my understanding" }).click();
  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: "Saved sessions (1)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Coming up \(2\)/ })).toBeVisible();

  await page.getByRole("button", { name: "Clear shared device" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Erase 1 saved session from this browser?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Erase device data" }).click();
  await expect(page.getByText("No review reminders yet.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("marrow.")))).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem("marrow.draft"))).toBeNull();
});
