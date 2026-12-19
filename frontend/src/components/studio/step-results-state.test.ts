import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RepairOutcome } from "@/lib/api/types";
import type { Graded } from "@/lib/grading";

vi.mock("@/lib/prefs", async (original) => ({
  ...(await original<typeof import("@/lib/prefs")>()),
  usePrefs: () => ({ theme: "paper", text: "100", font: "atkinson", lang: "en" }),
}));

const { ScoreDuel } = await import("@/components/results/score-duel");
const { StepResults } = await import("@/components/studio/step-results");
const engine = await import("@/lib/engine");

const duel = (rigid: number, meaning: number, penalized = 0) =>
  renderToStaticMarkup(createElement(ScoreDuel, { rigid, meaning, penalized }));

describe("the two grades", () => {
  it("marks the strict check red and Marrow green only when Marrow gave more", () => {
    const html = duel(19, 85, 6);
    expect(html).toContain("text-penalty");
    expect(html).toContain("text-rescued");
  });

  it("marks neither card when both grades are the same, at 0% or at 100%", () => {
    for (const score of [0, 64, 100]) {
      const html = duel(score, score);
      expect(html).not.toContain("text-penalty");
      expect(html).not.toContain("text-rescued");
    }
  });

  it("says so when neither grader found a key term", () => {
    const html = duel(0, 0);
    expect(html).toContain("No key terms found.");
    expect(html).toContain("Same score: neither grader found a key term yet.");
    expect(html).not.toContain("nothing was lost to spelling");
  });

  it("keeps the original comparison when one of two questions closes", () => {
    const { sealed, outcomes } = engine.applyRepairs(first.sealed, [
      { concept_id: "judicial", answer_text: "Courts interpret the laws." },
    ]);
    const html = results({ graded: { ...first, sealed }, outcomes: { judicial: outcomes[0] } });
    expect(html).toContain(`After practice ${sealed.repair.updated_score}% (+${sealed.repair.score_gain} points)`);
    expect(html).toContain("Same score: nothing was lost to spelling.");
    expect(html).not.toContain("Strict check 64% · Marrow 79%");
  });
});

// Sam's sample: two blind spots, and more confident than the recall showed.
const sam = engine.personas().find((p) => p.id === "sam")!;
const pack = engine.findPack(sam.study_pack_id)!;
const report = engine.auditRecall(pack, sam.recall_text, "keyboard", sam.jol_confidence);
const open = report.concept_results.filter((item) => item.status !== "mastered");
const first: Graded = {
  sealed: {
    pack,
    lesson_source: "bundled",
    report,
    repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
  },
  envelope: null,
  source: "device",
};

function results({
  graded = first,
  outcomes = {},
  saved = false,
  onSave,
}: {
  graded?: Graded;
  outcomes?: Record<string, RepairOutcome>;
  saved?: boolean;
  onSave?: () => void;
}) {
  return renderToStaticMarkup(
    createElement(StepResults, {
      graded,
      recallSource: "sample",
      recallText: sam.recall_text,
      outcomes,
      reviews: engine.spacedReviews(graded.sealed, "2026-12-17"),
      notice: null,
      profile: "Guest learner",
      saved,
      onRepair: async () => null,
      onEditRecall: () => {},
      onRemoveSaved: () => {},
      onSave,
    }),
  );
}

const fixed = (ids: string[]): Record<string, RepairOutcome> =>
  Object.fromEntries(
    open
      .filter((item) => ids.includes(item.concept_id))
      .map((item) => [
        item.concept_id,
        {
          concept_id: item.concept_id,
          label: item.label,
          repaired: true,
          status_before: item.status,
          status_after: "mastered",
          matched_terms: [],
          missing_terms: [],
          rescued_tokens: [],
          feedback: "Your answer matches the lesson check.",
        },
      ]),
  );

const after = (score: number): Graded => ({
  ...first,
  sealed: {
    ...first.sealed,
    repair: { covered: {}, updated_score: score, score_gain: score - report.meaning_score, repaired_ids: [] },
  },
});

describe("results for a sample session", () => {
  it("offers an explicit save, says what it keeps, and never the recall text", () => {
    const html = results({ onSave: () => {} });
    expect(html).toContain("Save to my review queue");
    expect(html).toContain("Saves the lesson title, your scores and the review questions on this device. Your recall text is not saved.");
    expect(html).not.toContain("This session is not saved");
  });

  it("shows the saved state once saved, and the old note when saving is not offered", () => {
    expect(results({ saved: true, onSave: () => {} })).toContain("Saved on this device for ");
    expect(results({ saved: true, onSave: () => {} })).not.toContain("Save to my review queue");
    expect(results({})).toContain("This session is not saved on this device.");
  });

  it("drops the blind-spot advice once no blind spot is left", () => {
    expect(open.length).toBe(2);
    expect(results({})).toContain("Start with the blind spots below.");
    const ids = open.map((item) => item.concept_id);
    expect(results({ graded: after(100), outcomes: fixed(ids) })).not.toContain("Start with the blind spots below.");
  });

  it("counts open ideas and spaced reviews the same way after one of two is fixed", () => {
    const html = results({ graded: after(79), outcomes: fixed([open[0].concept_id]) });
    expect(html).toContain("Practice 1 open idea");
    expect(html).toContain("The 2 ideas you missed at first come back for review on");
  });

  it("fills the score announcement only when practice changed the score", () => {
    expect(results({ graded: after(report.meaning_score) })).not.toContain("After practice, the score is");
    expect(results({ graded: after(79), outcomes: fixed([open[0].concept_id]) })).toContain("After practice, the score is 79%, up 15 points.");
  });
});
