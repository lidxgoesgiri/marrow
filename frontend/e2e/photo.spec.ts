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

test("a photo becomes editable text, and nothing is sent without consent", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/studio");
  await page.getByRole("radio", { name: /Cellular respiration/ }).check();
  await page.getByRole("button", { name: "Hide notes and start recall" }).click();
  await page.getByRole("tab", { name: "Paper photo" }).click();
  await page.getByLabel("Take or choose a photo").setInputFiles({
    name: "note.png",
    mimeType: "image/png",
    buffer: await notePhoto(page),
  });
  await expect(page.getByRole("img", { name: "The photo you chose" })).toBeVisible();

  // Asking to read online opens a consent dialog first; cancelling sends nothing.
  let uploads = 0;
  page.on("request", (r) => r.url().includes("/ocr/transcribe") && uploads++);
  await page.getByRole("button", { name: "Read it online" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Send this photo to be read online?" });
  await expect(dialog).toContainText("Google’s free service may use what it receives");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(uploads).toBe(0);

  await page.getByRole("button", { name: "Read it on this device" }).click();
  await expect(page.getByText(/^Reading confidence: (High|Medium|Low)/)).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("textbox", { name: "Your recall" })).toHaveValue(/mitochondria/i);
  expect(uploads).toBe(0);
});
