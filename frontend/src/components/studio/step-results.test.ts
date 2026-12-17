import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prefs", async (original) => ({
  ...(await original<typeof import("@/lib/prefs")>()),
  usePrefs: () => ({ theme: "paper", text: "100", font: "atkinson", lang: "id" }),
}));

const { Feedback } = await import("@/components/studio/step-results");

// Engine wording that has no Indonesian translation comes back from feedbackId with no lead.
const UNTRANSLATED = "An engine sentence with no translation yet.";

describe("practice feedback on the Indonesian page", () => {
  it("keeps the hint for an open idea when the engine sentence has no translation", () => {
    const html = renderToStaticMarkup(
      createElement(Feedback, { text: UNTRANSLATED, question: "Where do the notes go?", hint: "Into the folder.", bundled: true }),
    );
    expect(html).toContain("Tampilkan petunjuk dari pelajaran");
    expect(html).toContain(`<p lang="en">${UNTRANSLATED}</p>`);
    expect(html).toContain('<p class="mt-1" lang="en">Into the folder.</p>');
  });

  it("never marks a learner's own notes as English", () => {
    const html = renderToStaticMarkup(
      createElement(Feedback, {
        text: "Not in your recall yet. Fotosintesis terjadi di daun.",
        question: null,
        bundled: false,
      }),
    );
    expect(html).not.toContain('lang="en"');
  });
});
