import { expect, test } from "@playwright/test";
import biology from "../src/lib/demo/data/packs/biology_respiration.json";

test("the hero widget grades all three sample learners and the language pill switches", async ({ page }) => {
  await page.goto("/");
  const widget = page.locator("section", { has: page.getByRole("group", { name: "Choose a sample learner" }) }).last();
  await expect(widget.getByRole("button", { name: "Maya" })).toHaveAttribute("aria-pressed", "true");
  await expect(widget.getByText("19%", { exact: true })).toBeVisible();
  await expect(widget.getByText("85%", { exact: true })).toBeVisible();
  await expect(widget.getByText(/Marrow does not check every step/)).toBeVisible();

  await widget.getByRole("button", { name: "Budi" }).click();
  await expect(widget.getByRole("button", { name: "Budi" })).toHaveAttribute("aria-pressed", "true");
  await expect(widget.getByRole("heading", { name: "Budi’s recall of physics" })).toBeVisible();
  await expect(widget.getByText("43%", { exact: true })).toBeVisible();
  await expect(widget.getByText("92%", { exact: true })).toBeVisible();

  await widget.getByRole("button", { name: "Sam" }).click();
  await expect(widget.getByText("64%", { exact: true })).toHaveCount(2);

  const langButton = page.getByRole("button", { name: /^EN, switch language/ });
  await langButton.click();
  await expect(page.getByRole("button", { name: /^ID, ganti bahasa/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ingatan Sam tentang kewarganegaraan" })).toBeVisible();
  await expect(page.getByText(/Marrow tidak memeriksa setiap langkah/)).toBeVisible();
  await page.getByRole("button", { name: /^ID, ganti bahasa/ }).click();
  await expect(page.getByRole("button", { name: /^EN, switch language/ })).toBeVisible();
});

test("home keeps /limits links limited to navbar and footer", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('a[href="/limits"]')).toHaveCount(2);
});

test("every home illustration loads", async ({ page }) => {
  await page.goto("/");
  const images = page.locator("main img");
  await expect(images).toHaveCount(9);
  for (const img of await images.all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
  }
});

test("step drawings are complete for people who ask for reduced motion", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // The server cannot know the preference: the first client render must match its markup.
  expect(errors).toEqual([]);
  const steps = page.locator("ol").filter({ has: page.getByRole("heading", { name: "Recall", exact: true }) });
  await steps.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      steps.locator("svg *").evaluateAll(
        (els) =>
          els.filter((el) => {
            const dash = el.getAttribute("stroke-dasharray") ?? (el as SVGElement).style.strokeDasharray;
            const transform = (el as SVGElement).style.transform;
            return /^0(px)? /.test(dash) || /scaleY\(0\.25\)|translateY\(-10px\)/.test(transform);
          }).length,
      ),
    )
    .toBe(0);
});

test("pages load under the production security policy without violations", async ({ page }) => {
  const blocked: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) blocked.push(message.text());
  });
  for (const path of ["/", "/studio?persona=maya", "/review", "/limits"]) {
    const response = await page.goto(path);
    expect(response?.headers()["content-security-policy"], path).toContain("default-src 'self'");
    await page.waitForLoadState("networkidle");
  }
  expect(blocked).toEqual([]);
});

test("a lesson pasted into the hero widget gets a reason, not a silent 0%", async ({ page }) => {
  await page.goto("/");
  const widget = page.locator("section", { has: page.getByRole("group", { name: "Choose a sample learner" }) }).last();
  await expect(widget.getByText(/word for word/)).toHaveCount(0);
  await widget.getByRole("button", { name: "Edit this text to test live" }).click();
  await widget.getByRole("textbox").fill(biology.source_text);
  await expect(
    widget.getByText("Your recall repeats the lesson text almost word for word. Close the notes and use your own words.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(widget.getByText("Not scored yet: read the note below.")).toHaveCount(2);
  await expect(widget.getByRole("status")).toContainText("word for word", { timeout: 5000 });
});
