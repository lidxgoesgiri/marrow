import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

test("switches cleanly between English and Bahasa Indonesia across all routes and reloads", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelling should not cost you the idea.");

  // Switch to Bahasa Indonesia via the compact navbar flip toggle.
  await page.getByRole("button", { name: /^EN, switch language/ }).click();
  await expect(page.getByRole("button", { name: /^ID, ganti bahasa/ })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Salah eja seharusnya tak mengurangi nilai gagasanmu.");
  await expect(page.getByRole("link", { name: "Mulai sesi belajar" })).toBeVisible();

  // Persists across reloads and pages.
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Salah eja seharusnya tak mengurangi nilai gagasanmu.");

  // Studio (including Maya's results view) renders in Bahasa Indonesia.
  await page.goto("/studio?persona=maya");
  await expect(page.getByRole("heading", { name: "Dua nilai untuk jawaban yang sama" })).toBeVisible();
  await expect(page.getByText("Penilai ejaan ketat")).toBeVisible();
  await expect(page.getByText("Marrow, penilai toleran ejaan")).toBeVisible();
  await expect(page.getByText("Belum ada di jawabanmu.")).toBeVisible();
  await expect(page.getByText(/^Kamu memakai istilah kunci gagasan ini\./).first()).toBeVisible();
  await audit(page, "studio results in ID");

  // Review queue renders in Bahasa Indonesia.
  await page.goto("/review");
  await expect(page.getByRole("heading", { level: 1, name: "Antrean ulasan" })).toBeVisible();
  await audit(page, "review queue in ID");

  // Limits & accessibility renders in Bahasa Indonesia (including translated benchmark suites).
  await page.goto("/limits");
  await expect(page.getByRole("heading", { level: 1, name: "Aksesibilitas & batas" })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Disleksia: dieja sesuai bunyi" })).toBeVisible();
  await audit(page, "limits in ID at 1440px");

  // Switch back to English via the Reading comfort drawer.
  await page.getByRole("button", { name: "Kenyamanan baca" }).click();
  const sheet = page.getByRole("dialog", { name: "Kenyamanan baca" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("radio", { name: /English/ }).check();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("dialog", { name: "Reading comfort" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1, name: "Accessibility & limits" })).toBeVisible();
});

test("no WCAG 2.2 AA violations or sideways overflow in Bahasa Indonesia at 375px and 320px @ 130%", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("marrow.prefs", JSON.stringify({ lang: "id" })));

  for (const path of ["/", "/studio", "/studio?persona=maya", "/review", "/limits"]) {
    await page.goto(path);
    if (path.includes("persona")) {
      await page.getByRole("heading", { name: "Dua nilai untuk jawaban yang sama" }).waitFor();
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${path} in ID at 375px`).toBeLessThanOrEqual(0);
    await audit(page, `${path} in ID at 375px`);
  }

  // Also check 320px @ 130% text size in Bahasa Indonesia.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => localStorage.setItem("marrow.prefs", JSON.stringify({ lang: "id", text: "130" })));
  for (const path of ["/", "/studio", "/review", "/limits"]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${path} in ID at 320px @ 130%`).toBeLessThanOrEqual(0);
  }
  await context.close();
});
