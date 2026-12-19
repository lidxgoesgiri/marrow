import { expect, test, type Page } from "@playwright/test";

/** A synthetic "handwritten" recall: printed text drawn on a canvas in the page. */
async function notePhoto(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 360;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#111";
    ctx.font = "56px Georgia, serif";
    ctx.fillText("glucose and oxygen go into the cell.", 40, 120);
    ctx.fillText("the mitochondria make energy as ATP.", 40, 230);
    return canvas.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

test("a photo becomes editable text, persists across tabs, and nothing is sent without consent", async ({ page }) => {
  test.setTimeout(120_000);
  // Expose online OCR in this test to verify the consent dialog and pure Cancel behavior.
  await page.route("**/api/v1/health", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "ok",
        version: "0.1.0",
        rules_version: "marrow-v1.0",
        vision_provider: "gemini",
        offline_mirror_supported: true,
      }),
    });
  });

  await page.goto("/studio");
  await page.getByRole("radio", { name: /Cellular respiration/ }).check();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  await page.getByRole("tab", { name: "Paper photo" }).click();

  await expect(page.getByRole("button", { name: "Take a photo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try Maya’s sample photo" })).toBeVisible();

  await page.getByLabel("Upload a photo").setInputFiles({
    name: "note.png",
    mimeType: "image/png",
    buffer: await notePhoto(page),
  });
  await expect(page.getByRole("img", { name: "The photo you chose" })).toBeVisible();

  // Switching tabs must keep the uploaded photo intact.
  await page.getByRole("tab", { name: "Keyboard" }).click();
  await page.getByRole("tab", { name: "Paper photo" }).click();
  await expect(page.getByRole("img", { name: "The photo you chose" })).toBeVisible();

  // Asking to read online opens a consent dialog first; Cancel closes cleanly without uploading or starting local OCR.
  const readers = page.getByRole("button", { name: /Read it on this device|Read handwriting online/ });
  await expect(readers).toHaveText(["Read it on this device", "Read handwriting online"]);
  await expect(readers.first()).toHaveAttribute("data-variant", "default");
  await expect(readers.last()).toHaveAttribute("data-variant", "outline");
  let uploads = 0;
  page.on("request", (r) => r.url().includes("/ocr/transcribe") && uploads++);
  await page.getByRole("button", { name: "Read handwriting online" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Send this photo to be read online?" });
  await expect(dialog).toContainText("Google’s free service may use what it receives");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Reading your photo…")).toBeHidden();
  expect(uploads).toBe(0);

  await page.getByRole("button", { name: "Read it on this device" }).click();
  await expect(page.getByText(/^Reading confidence: (High|Medium|Low)/)).toBeVisible({ timeout: 90_000 });
  await expect(readers.first()).toHaveAttribute("data-variant", "outline");
  await expect(page.getByRole("textbox", { name: "Your recall" })).toHaveValue(/mitochondria/i);
  expect(uploads).toBe(0);
});

test("Maya's sample photo is read on the device, first line included", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/studio");
  await page.getByRole("radio", { name: /Cellular respiration/ }).check();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  await page.getByRole("tab", { name: "Paper photo" }).click();
  await page.getByRole("button", { name: "Try Maya’s sample photo" }).click();
  await page.getByRole("button", { name: "Read it on this device" }).click();
  await expect(page.getByText(/^Reading confidence: (High|Medium)/)).toBeVisible({ timeout: 120_000 });
  const recall = page.getByRole("textbox", { name: "Your recall" });
  await expect(recall).toHaveValue(/^mitokndria = pwrhouse of the sel\./);
  await expect(recall).toHaveValue(/watr\.\s+the enrgy is stord in atp so the sel can moov and gro\.$/);
});
