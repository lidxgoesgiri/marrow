import { expect, test } from "@playwright/test";

test("after one visit, Marrow opens, grades, and repairs with no connection", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  await page.goto("/studio?persona=sam");
  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  await expect(page.getByText("Offline mode, running on this device")).toBeVisible();
  await expect(page.getByText(/Unable to reach the server/)).toBeVisible();
  await expect(page.getByText("64%", { exact: true })).toHaveCount(2);

  await page.getByLabel("What do the courts do with the laws?").fill("The courts decide if laws follow the constitution.");
  await page.getByRole("button", { name: "Check my answer" }).first().click();
  await expect(page.getByText(/^The score is now \d+%\.$/)).toBeAttached();
  await page.getByRole("button", { name: "Save to my review queue" }).click();

  await page.goto("/review");
  await expect(page.getByRole("heading", { name: "Review queue" })).toBeVisible();
  // Saved while offline, the sample shows in the review queue.
  await expect(page.getByText(/Checks and balances/).first()).toBeVisible();
});

for (const width of [320, 375]) {
  test(`no sideways scrolling at ${width}px, even at 130% text`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await context.newPage();
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("marrow.prefs", JSON.stringify({ text: "130" })));
    for (const path of ["/", "/studio", "/studio?persona=maya", "/review", "/limits"]) {
      await page.goto(path);
      if (path.includes("persona")) await page.getByRole("heading", { name: "Two grades for the same answer" }).waitFor();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
    await context.close();
  });
}

test("a slow server never delays the grade or shows the offline notice", async ({ page }) => {
  await page.route("**/api/v1/audits", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.continue();
  });
  await page.goto("/studio?persona=sam");
  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible({ timeout: 2000 });
  await expect(page.getByText("64%", { exact: true })).toHaveCount(2);
  await page.waitForResponse("**/api/v1/audits");
  await expect(page.getByText(/Unable to reach the server/)).toHaveCount(0);
});

async function openPhotoTab(page: import("@playwright/test").Page) {
  await page.goto("/studio");
  await page.getByRole("radio", { name: /Cellular respiration/ }).check();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  await page.getByRole("tab", { name: "Paper photo" }).click();
}

test("opening the photo tab online lets the device reader work offline later", async ({ page, context }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  const language = page.waitForResponse((r) => r.url().includes("/ocr/eng.traineddata") && r.ok(), {
    timeout: 60_000,
  });
  await openPhotoTab(page);
  await language;
  await page.waitForTimeout(2_000);

  await context.setOffline(true);
  await page.reload();
  await openPhotoTab(page);
  await page.getByRole("button", { name: "Try Maya’s sample photo" }).click();
  await page.getByRole("button", { name: "Read it on this device" }).click();
  await expect(page.getByText(/^Reading confidence: (High|Medium)/)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("textbox", { name: "Your recall" })).toHaveValue(/^mitokndria/);
});

test("offline with no reader downloaded, the message says so instead of blaming the photo", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  await openPhotoTab(page);
  await page.getByRole("button", { name: "Try Maya’s sample photo" }).click();
  await page.getByRole("button", { name: "Read it on this device" }).click();
  await expect(page.getByText(/photo reader has not been downloaded/)).toBeVisible({ timeout: 60_000 });
});
