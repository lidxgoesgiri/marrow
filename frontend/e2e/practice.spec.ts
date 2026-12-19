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

for (const [width, height, prefs] of [
  [375, 812, { lang: "en", text: "100", theme: "light" }],
  [320, 660, { lang: "id", text: "130", theme: "contrast" }],
] as const) {
  test(`a sample link opens scrolled to its results without a layout shift at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((saved) => {
      localStorage.setItem("marrow.prefs", JSON.stringify(saved));
      const shift = { total: 0 };
      Object.assign(window, { shift });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
          if (!e.hadRecentInput) shift.total += e.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    }, prefs);
    await page.goto("/studio?persona=maya");
    await expect(page.locator("#res-summary")).toBeInViewport();
    await page.waitForTimeout(500);
    const total = await page.evaluate(() => (window as unknown as { shift: { total: number } }).shift.total);
    expect(total).toBeLessThan(0.05);
  });
}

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
  await expect(page.locator("#res-summary")).toHaveText("After practice 100% (+15 points)");
  await expect(page.getByText("85%", { exact: true })).toBeVisible();
  await expect(page.getByText("19%", { exact: true })).toBeVisible();
  await expect(page.getByText("Strict check 19% · Marrow 100%")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: ANSWER })).toBeVisible();
});

test("the review queue shows the question and keeps the answer behind a disclosure", async ({ page }) => {
  await page.goto("/studio?persona=maya");
  await page.getByRole("button", { name: "Save to my review queue" }).click();
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: QUESTION }).first()).toBeVisible();
  await expect(page.getByText(ANSWER).first()).toBeHidden();
  await page.getByText("Compare with the lesson").first().click();
  await expect(page.getByText(ANSWER).first()).toBeVisible();
});

test("reading aloud asks the open question and never says the lesson's answer", async ({ page }) => {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    Object.assign(window, { __spoken: spoken });
    window.speechSynthesis.cancel = () => {};
    window.speechSynthesis.speak = (u) => {
      spoken.push(u.text);
      setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 0);
    };
  });
  const heard = async () => {
    await page.evaluate(() => ((window as unknown as { __spoken: string[] }).__spoken.length = 0));
    await page.getByRole("button", { name: "Read feedback aloud" }).click();
    await expect(page.getByRole("button", { name: "Read feedback aloud" })).toBeVisible();
    return (await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).join(" ");
  };
  await page.goto("/studio?persona=maya");
  const card = page.getByRole("listitem").filter({ has: page.getByRole("textbox", { name: QUESTION }) });

  const before = await heard();
  expect(before).toContain(`Next, answer this question: ${QUESTION}`);
  expect(before).not.toMatch(/Glycolysis splits|pyruvate/i);

  // Naming the step without saying what happens keeps it open, at the same score.
  await card.getByRole("textbox").fill("I do not know what glycolysis means.");
  await card.getByRole("button", { name: "Check my answer" }).click();
  await expect(card.getByText(/^That is fine\. Open the hint/)).toBeVisible();
  await expect(page.getByText("Strict check 19% · Marrow 85%")).toBeVisible();
  await expect(card.getByText(/glucose is split into pyruvate/)).toBeHidden();
  const afterWrong = await heard();
  expect(afterWrong).toContain(`Next, answer this question: ${QUESTION}`);
  expect(afterWrong).not.toMatch(/Glycolysis splits|pyruvate/i);

  await card.getByRole("textbox").fill("During glycolysis in the cytoplasm glucose splits into oxygen and water.");
  await card.getByRole("button", { name: "Check my answer" }).click();
  await expect(card.getByText("Check this idea: your answer goes against the lesson.")).toBeVisible();
  await expect(page.getByText("Strict check 19% · Marrow 85%")).toBeVisible();

  await card.getByRole("textbox").fill("Glucose breaks down into two pyruvate molecules.");
  await card.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.locator("#res-summary")).toBeFocused();
  const afterRight = await heard();
  expect(afterRight).toContain("the score is 100 percent");
  expect(afterRight).toContain("up 15 points");
  expect(afterRight).toContain("No idea is left open.");
  expect(afterRight).not.toContain("Next, answer this question");
});

test("with two open ideas, closing one moves on to the other question", async ({ page }) => {
  await page.goto("/studio?persona=sam");
  const courts = "What do the courts do with the laws?";
  const why = "Why do democracies use checks and balances?";
  await expect(page.getByRole("button", { name: "Practice 2 open ideas" })).toBeVisible();
  await page.getByRole("textbox", { name: courts }).fill("The courts can disregard the constitution.");
  await page.getByRole("button", { name: "Check my answer" }).first().click();
  await expect(page.getByText(/^Marrow could not match this to the lesson check\./)).toBeVisible();
  await expect(page.getByText("Strict check 64% · Marrow 64%")).toBeVisible();
  await page.getByRole("textbox", { name: courts }).fill("The courts interpret laws and check that they follow the constitution.");
  await page.getByRole("button", { name: "Check my answer" }).first().click();
  await expect(page.locator("#res-summary")).toHaveText("After practice 79% (+15 points)");
  await expect(page.getByText("64%", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("textbox", { name: why })).toBeFocused();
  await expect(page.getByRole("button", { name: "Practice 1 open idea" })).toBeVisible();
});

test("a learner can compare a full term match with the source offline and revise it", async ({ page, context }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/studio");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  await page.getByRole("tab", { name: "Your own notes" }).click();
  await page.getByRole("textbox", { name: "Lesson title" }).fill("A map of a fictional park");
  await page.getByRole("textbox", { name: "Your notes" }).fill(
    "The red bridge is north of the library. The blue lake is east of the market. The yellow tower is south of the station. The green playground is west of the museum.",
  );
  await page.getByRole("button", { name: "Build my lesson" }).click();
  await expect(page.getByText("A map of a fictional park", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  const text = "I remember the library has a red bridge to its north. East of the market is the blue lake. South of the station is a yellow tower. West of the museum is a green playground.";
  await page.getByRole("textbox", { name: "Your recall" }).fill(text);
  await page.getByRole("button", { name: "Next: rate your confidence" }).click();
  await page.getByRole("button", { name: "I don’t know (50%)" }).click();
  await page.getByRole("button", { name: "Check my recall" }).click();
  await expect(page.locator("#res-summary")).toHaveText("Key term coverage only: 100%");
  const compare = page.locator("details").filter({ hasText: "Compare with your notes" });
  await compare.locator("summary").press("Enter");
  await expect(compare.getByText(/The red bridge is north of the library/)).toBeVisible();
  await expect(compare.getByText(/I remember the library/)).toBeVisible();
  await compare.getByRole("button", { name: "The meaning matches" }).click();
  await expect(compare.getByRole("status")).toContainText("Your score has not changed");
  await compare.getByRole("button", { name: "Revise my answer" }).click();
  await expect(page.getByRole("textbox", { name: "Your recall" })).toHaveValue(text);
});
