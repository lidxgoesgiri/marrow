import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("an unrelated split never closes Maya's question, even offline", async ({ page, context }) => {
  await page.goto("/studio?persona=maya");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  for (const offline of [false, true]) {
    await context.setOffline(offline);
    await page.reload();
    const answer = page.locator("#answer-glycolysis");
    const submit = page.getByRole("button", { name: "Check my answer" });
    for (const wrong of ["I split my lunch with my friend.", "Glucose splits into two molecules of oxygen."]) {
      await answer.fill(wrong);
      await submit.click();
      await expect(submit).toBeEnabled();
      await expect(answer).toBeVisible();
      await expect(page.locator("#res-summary")).toContainText("85%");
    }
    await answer.fill("One six-carbon glucose is split into two three-carbon pyruvate molecules.");
    await submit.click();
    await expect(page.locator("#res-summary")).toContainText("100%");
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download offline proof" }).click(),
    ]);
    const proof = readFileSync(await file.path(), "utf8");
    expect(proof).toContain("Recall source</th><td>Original sample");
    expect(proof).toContain("Difference from the strict check");
    expect(proof).not.toContain("lunch");
  }
});

test("downloads wait while a practice answer is being checked", async ({ page }) => {
  await page.route("**/api/v1/audits/repair", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.goto("/studio?persona=maya");
  await page.locator("#answer-glycolysis").fill("Glucose is split into two pyruvate molecules.");
  await page.getByRole("button", { name: "Check my answer" }).click();
  const download = page.getByRole("button", { name: "Download offline proof" });
  await expect(download).toBeDisabled();
  await expect(page.getByText("Your practice answer is still being checked. Downloads wait for its score.")).toBeVisible();
  await expect(page.locator("#res-summary")).toContainText("100%");
  await expect(download).toBeEnabled();
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(readFileSync(await file.path(), "utf8")).toContain("100%");
});

test("a local result stays local when the network returns", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await context.setOffline(true);
  await page.goto("/studio?persona=budi");
  await expect(page.getByText(/Unable to reach the server/)).toBeVisible();
  await page.locator("#answer-resistance").fill("Resistance slows current.");
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.locator("#res-summary")).toContainText("100%");
  const card = page.getByRole("listitem").filter({ hasText: "Resistance slows the current" });
  await expect(card.getByText("From your first recall")).toBeVisible();
  let posts = 0;
  page.on("request", (r) => { if (r.method() === "POST") posts++; });
  await context.setOffline(false);
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await expect(page.getByText(/Unable to reach the server/)).toHaveCount(0);
  await expect(page.getByText("This result was calculated on this device.")).toBeVisible();
  expect(posts).toBe(0);
});

test("large Indonesian text keeps the practice shortcut in reach and hints private", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await page.addInitScript(() => {
    localStorage.setItem("marrow.prefs", JSON.stringify({ lang: "id", text: "130", theme: "contrast" }));
    window.speechSynthesis.speak = (u) => {
      document.body.dataset.speech = u.lang + " " + u.text;
      u.onend?.(new Event("end") as SpeechSynthesisEvent);
    };
  });
  await page.goto("/studio?persona=maya");
  const shortcut = page.getByRole("button", { name: /Latih 1 gagasan/ });
  await expect(shortcut).toBeInViewport({ ratio: 0.95 });
  await page.getByRole("button", { name: "Bacakan umpan balik" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-speech", /^id-ID .*Apa yang terjadi pada glukosa/);
  await expect(page.locator("body")).not.toHaveAttribute("data-speech", /piruvat/i);
  await shortcut.press("Enter");
  const answer = page.getByRole("textbox", { name: /Apa yang terjadi pada glukosa/ });
  await expect(answer).toBeFocused();
  const hint = page.getByText(/Di sitoplasma, glukosa dipecah/);
  await expect(hint).toBeHidden();
  await page.getByText("Tampilkan petunjuk dari pelajaran").first().click();
  await expect(hint).toBeVisible();
  await page.getByRole("button", { name: "Simpan ke antrean ulasanku" }).click();
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: /Apa yang terjadi pada glukosa/ }).first()).toBeVisible();
});
