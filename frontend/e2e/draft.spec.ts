import { expect, test, type Page } from "@playwright/test";

const RECALL = "Glucose and oxygen go into the cell. The mitochondria make energy as ATP.";

async function startRecall(page: Page) {
  await page.goto("/studio");
  await page.getByRole("radio", { name: /Cellular respiration/ }).check();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  await page.getByRole("tab", { name: "Paper photo" }).click();
  await page.getByRole("textbox", { name: "Your recall" }).fill(RECALL);
}

async function continueRecall(page: Page) {
  await expect(page.getByRole("heading", { name: "Continue your last session?" })).toBeFocused();
  await page.getByRole("button", { name: "Continue my session" }).click();
  await expect(page.getByRole("heading", { name: "Recall from memory" })).toBeFocused();
  await expect(page.getByText(/^Notes are hidden\. .*Cellular respiration/)).toBeVisible();
  await expect(page.getByRole("tab", { name: "Paper photo" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: "Your recall" })).toHaveValue(RECALL);
}

test("a reload in the recall step brings back the lesson, step, tab and text", async ({ page }) => {
  await startRecall(page);
  await page.reload();
  await continueRecall(page);
});

test("a visit to the review queue and back keeps the recall", async ({ page }) => {
  await startRecall(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Review/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();
  await page.goBack();
  await continueRecall(page);
});

test("a reload keeps notes that are not built into a lesson yet", async ({ page }) => {
  await page.goto("/studio");
  await page.getByRole("tab", { name: "Your own notes" }).click();
  await page.getByRole("textbox", { name: "Lesson title" }).fill("Photosynthesis");
  await page.getByRole("textbox", { name: "Your notes" }).fill("Plants use sunlight to make sugar.");
  await page.reload();
  await page.getByRole("button", { name: "Continue my session" }).click();
  await expect(page.getByRole("tab", { name: "Your own notes" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: "Lesson title" })).toHaveValue("Photosynthesis");
  await expect(page.getByRole("textbox", { name: "Your notes" })).toHaveValue("Plants use sunlight to make sugar.");
});

test("Start new drops the draft, and typed text never reaches localStorage", async ({ page }) => {
  await startRecall(page);
  const kept = await page.evaluate(() => Object.values(localStorage).some((v) => v.includes("mitochondria")));
  expect(kept).toBe(false);
  await page.reload();
  await page.getByRole("button", { name: "Start new" }).click();
  await expect(page.getByRole("heading", { name: "Read the lesson" })).toBeFocused();
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("marrow.draft"))).toBeNull();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Read the lesson" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue my session" })).toHaveCount(0);
});
