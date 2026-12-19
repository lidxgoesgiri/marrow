import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { hold, tabTo } from "./helpers";

// Every step below uses the keyboard only: no mouse clicks anywhere in this file.

test("Maya's sample: grade, fix the blind spot, download proof and calendar", async ({ page }) => {
  await page.goto("/");
  await tabTo(page, page.getByRole("link", { name: "Try Maya’s sample" }));
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Two grades for the same answer" })).toBeVisible();
  await expect(page.getByText("19%", { exact: true })).toBeVisible();
  await expect(page.getByText("85%", { exact: true })).toBeVisible();
  await expect(page.getByText("Connected")).toBeVisible();

  const answer = page.getByLabel("What happens to glucose in the cytoplasm, before the mitochondria?");
  await tabTo(page, answer);
  await page.keyboard.type("glucose gets split in the sitoplasm first. that is glycolisis");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Check my answer" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("After practice, the score is 100%, up 15 points.")).toBeAttached();
  await expect(page.getByText("After practice 100% (+15 points)")).toBeVisible();

  await tabTo(page, page.getByRole("button", { name: "Download offline proof" }));
  const [proof] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  const html = await readFile((await proof.path())!, "utf8");
  expect(Buffer.byteLength(html)).toBeLessThan(15_000);
  expect(html).toContain("mitochondria");
  expect(html).toContain("85% to 100% (+15 points)");

  await tabTo(page, page.getByRole("button", { name: "Add review reminders to my calendar" }));
  const [ics] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  const calendar = await readFile((await ics.path())!, "utf8");
  expect(calendar.match(/BEGIN:VEVENT/g)).toHaveLength(2);
});

test("a full session from lesson to results with the keyboard", async ({ page }) => {
  await page.goto("/studio");

  // Step 1: choose a lesson with the arrow keys.
  const first = page.getByRole("radio", { name: /Cellular respiration/ });
  await tabTo(page, first);
  await hold(page, "ArrowRight");
  await expect(page.getByRole("radio", { name: /Checks and balances/ })).toBeChecked();
  await hold(page, "ArrowLeft");
  await expect(first).toBeChecked();
  await tabTo(page, page.getByRole("button", { name: "Hide notes and start recall" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Recall from memory" })).toBeFocused();

  // Step 2: an empty recall is refused with a message next to the field.
  await tabTo(page, page.getByRole("button", { name: "Next: rate your confidence" }));
  await page.keyboard.press("Enter");
  const recall = page.getByRole("textbox", { name: "Your recall" });
  await expect(recall).toBeFocused();
  await expect(recall).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.type(
    "the cel takes in glucos and oxigen. the mitokondria is the powerhouse and makes enrgy as ATP. carbon dyoxide and water are waist.",
  );
  await tabTo(page, page.getByRole("button", { name: "Next: rate your confidence" }));
  await page.keyboard.press("Enter");

  // Step 3: set confidence with the slider's arrow keys.
  await expect(page.getByRole("heading", { name: /How confident are you/ })).toBeFocused();
  const slider = page.getByRole("slider", { name: "My confidence" });
  await tabTo(page, slider);
  await hold(page, "ArrowRight");
  await hold(page, "ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuenow", "60");
  await tabTo(page, page.getByRole("button", { name: "Check my recall" }));
  await page.keyboard.press("Enter");

  // Step 4: results, with the misspelled words rescued.
  await expect(page.getByRole("heading", { name: "Results and fixes" })).toBeFocused();
  await expect(page.getByText("You felt 60% sure.", { exact: false })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "mitokondria" }).first()).toBeVisible();
});
