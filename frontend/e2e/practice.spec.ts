import { expect, test } from "@playwright/test";

const QUESTION = "What happens to glucose in the cytoplasm, before the mitochondria?";
const ANSWER = "Glycolysis splits glucose in the cytoplasm";

test("on a phone, both scores and the way to practice are on the first screen of the results", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/studio?persona=maya");
  const summary = page.getByText("Strict check 19% · Marrow 85%");
  const practice = page.getByRole("button", { name: "Practice 1 open idea" });
  await expect(summary).toBeInViewport();
  await expect(practice).toBeInViewport();
  await practice.click();
  await expect(page.getByRole("textbox", { name: QUESTION })).toBeFocused();
});

test("an open idea asks its question first, and a denied answer does not close it", async ({ page }) => {
  await page.goto("/studio?persona=maya");
  const card = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: QUESTION }) });
  await expect(card).toBeVisible();
  // The lesson's answer is not on the card, for the eye or for a screen reader, until asked for.
  await expect(card.getByText(ANSWER)).toHaveCount(0);
  await expect(card.getByText(/glucose is split into pyruvate/)).toBeHidden();

  await card.getByRole("textbox", { name: QUESTION }).fill("Glucose is never split during glycolysis in the cytoplasm.");
  await card.getByRole("button", { name: "Check my answer" }).click();
  await expect(card.getByText("Check this idea: your answer goes against the lesson.")).toBeVisible();
  await expect(page.getByText("Strict check 19% · Marrow 85%")).toBeVisible();
  await card.getByText("Show a hint from the lesson").click();
  await expect(card.getByText(/glucose is split into pyruvate/)).toBeVisible();

  await card.getByRole("textbox", { name: QUESTION }).fill("glucose gets split in the sitoplasm first. that is glycolisis");
  await card.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("Strict check 19% · Marrow 100%")).toBeVisible();
  await expect(page.getByRole("heading", { name: ANSWER })).toBeVisible();
});

test("the review queue shows the question and keeps the answer behind a disclosure", async ({ page }) => {
  await page.goto("/studio?persona=maya");
  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: QUESTION }).first()).toBeVisible();
  await expect(page.getByText(ANSWER).first()).toBeHidden();
  await page.getByText("Compare with the lesson").first().click();
  await expect(page.getByText(ANSWER).first()).toBeVisible();
});
