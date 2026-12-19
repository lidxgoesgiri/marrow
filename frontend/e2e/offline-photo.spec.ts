import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SAVE = "Save the photo reader for offline use (about 7 MB)";

/** Uncaught errors in the page, such as a worker script that failed to load. */
function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** One online visit installs the offline cache for the app itself, not the photo reader. */
async function visitOnce(page: Page) {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

async function openPhotoTab(page: Page) {
  await page.goto("/studio");
  await page.getByRole("radio", { name: /Cellular respiration/ }).check();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  await page.getByRole("tab", { name: "Paper photo" }).click();
}

async function readSamplePhoto(page: Page) {
  await page.getByRole("button", { name: "Try Maya’s sample photo" }).click();
  await page.getByRole("button", { name: "Read it on this device" }).click();
}

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
}

test("offline with the reader never saved, the photo tab says what to do and nothing throws", async ({
  page,
  context,
}) => {
  const errors = pageErrors(page);
  await visitOnce(page);
  await page.goto("/studio");
  await context.setOffline(true);
  await openPhotoTab(page);
  await expect(page.getByText(/^The photo reader is not saved on this device yet\. Next time you are online/)).toBeVisible();
  await expect(page.getByRole("button", { name: SAVE })).toHaveCount(0);

  await readSamplePhoto(page);
  await expect(page.getByRole("status").filter({ hasText: /open the Paper photo tab and select Save the photo reader/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Read it on this device" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Save the photo reader: progress, Ready offline on later visits, then reading with no connection", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const errors = pageErrors(page);
  await visitOnce(page);
  // Opened offline, the tab cannot fetch the reader in the background, so only the button does.
  await context.setOffline(true);
  await openPhotoTab(page);
  await expect(page.getByText(/^The photo reader is not saved on this device yet/)).toBeVisible();
  await context.setOffline(false);
  const save = page.getByRole("button", { name: SAVE });
  await expect(save).toBeVisible();
  await audit(page, "photo tab with the save button");

  // Every step of the download is announced; the bar can come and go faster than a poll.
  await page.evaluate(() => {
    const heard: string[] = [];
    Object.assign(window, { __heard: heard });
    new MutationObserver(() => {
      const bar = document.querySelector('[role="progressbar"][aria-label="Photo reader download"]');
      if (bar && !heard.includes("bar")) heard.push("bar");
      for (const status of document.querySelectorAll('[role="status"]')) {
        const text = status.textContent ?? "";
        if (text.startsWith("Saving the photo reader:") && heard.at(-1) !== text) heard.push(text);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await save.click();
  const ready = page.getByText("Ready offline", { exact: true });
  await expect(ready).toBeVisible({ timeout: 90_000 });
  await expect(ready, "focus stays where the button was").toBeFocused();
  const heard = await page.evaluate(() => (window as unknown as { __heard: string[] }).__heard);
  expect(heard[0]).toBe("bar");
  const percents = heard.slice(1).map((line) => Number(line.match(/(\d+)%$/)?.[1]));
  expect(percents.length).toBeGreaterThan(1);
  expect(percents).toEqual([...percents].sort((a, b) => a - b));
  expect(percents.at(-1)).toBe(100);
  await audit(page, "photo tab, reader saved");

  // The saved state comes from the offline cache, so a later visit shows it with no download.
  const downloads: string[] = [];
  page.on("request", (request) => request.url().includes("/ocr/") && downloads.push(request.url()));
  await openPhotoTab(page);
  await expect(page.getByText("Ready offline", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: SAVE })).toHaveCount(0);
  expect(downloads).toEqual([]);

  await context.setOffline(true);
  await openPhotoTab(page);
  await expect(page.getByText("Ready offline", { exact: true })).toBeVisible();
  await readSamplePhoto(page);
  await expect(page.getByText(/^Reading confidence: (High|Medium)/)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("textbox", { name: "Your recall" })).toHaveValue(/^mitokndria/);
  expect(errors).toEqual([]);
});

test("opening the photo tab online downloads nothing until the learner asks", async ({ page }) => {
  const reader: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/ocr/")) reader.push(request.url());
  });
  await visitOnce(page);
  await openPhotoTab(page);
  await expect(page.getByRole("button", { name: SAVE })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(reader).toEqual([]);
  await expect(page.getByText("Ready offline", { exact: true })).toBeHidden();
});

test("a reader file that fails to download is reported, never waited on forever", async ({ page, context }) => {
  const errors = pageErrors(page);
  await context.route("**/ocr/eng.traineddata.gz", (route) => route.fulfill({ status: 503, body: "" }));
  await visitOnce(page);
  await openPhotoTab(page);
  await readSamplePhoto(page);
  await expect(page.getByText(/^The photo reader did not start\. Check your connection/)).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: SAVE }).click();
  await expect(page.getByText(/^The photo reader was not saved\./)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: SAVE })).toBeFocused();
  expect(errors).toEqual([]);
});

test("in Indonesian and high contrast, the saved reader reads as Siap offline", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("marrow.prefs", JSON.stringify({ theme: "contrast", lang: "id" })));
  await visitOnce(page);
  await page.goto("/studio");
  await page.getByRole("radio", { name: /Cellular respiration/ }).check();
  await page.getByRole("button", { name: "Sembunyikan catatan & mulai ingat" }).click();
  await page.getByRole("tab", { name: "Foto kertas" }).click();
  await page.getByRole("button", { name: "Simpan pembaca foto untuk dipakai offline (sekitar 7 MB)" }).click();
  await expect(page.getByText("Siap offline", { exact: true })).toBeVisible({ timeout: 90_000 });
  await audit(page, "photo tab, reader saved, ID + high contrast");
});
