import { expect, test } from "@playwright/test";

// The phone, tablet and landscape sizes the improvement plan asks about, in the hardest
// setting: Indonesian copy at 130% text.
const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
];
const ROUTES = ["/", "/studio", "/studio?persona=maya", "/review", "/limits", "/privacy"];

for (const size of VIEWPORTS) {
  test(`no sideways scroll and a reachable Reading comfort close at ${size.width}×${size.height}, ID 130%`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("marrow.prefs", JSON.stringify({ lang: "id", text: "130" })));
    for (const path of ROUTES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `sideways scroll on ${path}`).toBeLessThanOrEqual(0);
    }

    await page.goto("/");
    await page.getByRole("button", { name: "Kenyamanan baca" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    // The X in the drawer header and the full-width Close at its foot both stay on screen.
    const closes = sheet.getByRole("button", { name: "Tutup" });
    await expect(closes).toHaveCount(2);
    for (const i of [0, 1]) await expect(closes.nth(i)).toBeInViewport();
  });
}
