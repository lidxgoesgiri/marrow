import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

async function contrastMode(page: Page) {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("marrow.prefs", JSON.stringify({ theme: "contrast", text: "130" })));
}

const ROUTES = ["/", "/studio", "/studio?persona=maya", "/review", "/limits", "/privacy", "/nowhere"];

for (const theme of ["paper", "contrast"] as const) {
  for (const lang of ["en", "id"] as const) {
    test(`no WCAG 2.2 AA violations on every route: ${theme} theme, ${lang.toUpperCase()}`, async ({ page }) => {
      await page.goto("/");
      await page.evaluate((prefs) => localStorage.setItem("marrow.prefs", JSON.stringify(prefs)), { theme, lang });
      for (const path of ROUTES) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await audit(page, `${path} (${theme}, ${lang})`);
      }
    });
  }
}

test("no violations on results, in both color themes", async ({ page }) => {
  await page.goto("/studio?persona=budi");
  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  await audit(page, "results");
  await contrastMode(page);
  await page.goto("/studio?persona=budi");
  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  await audit(page, "results in high contrast");
});

test("no violations on the recall and confidence steps", async ({ page }) => {
  await page.goto("/studio");
  await page.getByRole("radio", { name: /Ohm/ }).check();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  await page.getByRole("button", { name: "Next: rate your confidence" }).click();
  await expect(page.getByRole("textbox", { name: "Your recall" })).toHaveAttribute("aria-invalid", "true");
  await audit(page, "recall step with an error");
  await page.getByRole("tab", { name: "Paper photo" }).click();
  await audit(page, "paper photo tab");
  await page.getByRole("tab", { name: "Keyboard" }).click();
  await page.getByRole("button", { name: /Load a sample recall/ }).click();
  await page.getByRole("button", { name: "Next: rate your confidence" }).click();
  await audit(page, "confidence step");
});

test("no violations with Reading comfort open, in high contrast", async ({ page }) => {
  await contrastMode(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Reading comfort" }).click();
  await expect(page.getByRole("dialog", { name: "Reading comfort" })).toBeVisible();
  await audit(page, "reading comfort sheet");
});

test("no WCAG 2.2 AA violations at 375px mobile on /limits and /studio", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/limits");
  await audit(page, "limits at 375px");
  await page.goto("/studio");
  await audit(page, "studio at 375px");
});

test("hand-drawn underlines are hidden from screen readers", async ({ page }) => {
  await page.goto("/studio?persona=maya");
  const underlines = page.locator("svg.rough-annotation");
  await expect(underlines.first()).toBeAttached();
  await expect(page.locator("svg.rough-annotation:not([aria-hidden='true'])")).toHaveCount(0);
});
