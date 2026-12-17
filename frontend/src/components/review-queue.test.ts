import { describe, expect, it } from "vitest";
import type { SavedReview, SavedSession } from "@/lib/store";

const { checkReviewAnswer, queueGroups } = await import("@/components/review-queue");

const today = "2026-12-17";
const QUESTION = "What happens to glucose in the cytoplasm, before the mitochondria?";

const review = (due_date: string, done = false, prompt = QUESTION): SavedReview => ({
  concept_id: "glycolysis",
  label: "Glycolysis splits glucose in the cytoplasm",
  prompt,
  interval_days: 3,
  due_date,
  done,
});

const session = (id: string, reviews: SavedReview[], sampleName?: string): SavedSession => ({
  id,
  savedAt: "2026-12-13T08:00:00.000Z",
  packId: "biology-respiration",
  packTitle: "Cellular respiration",
  sampleName,
  rigidScore: 19,
  meaningScore: 85,
  updatedScore: null,
  reviews,
});

describe("the review queue groups", () => {
  it("sorts reminders into due, coming up, and done, earliest first", () => {
    const groups = queueGroups(
      [
        session("a", [
          review("2026-12-24"),
          review("2026-12-16"),
          review("2026-12-17", false, "Why?"),
          review("2026-12-20", true),
        ]),
      ],
      today,
    );
    expect(groups.due.map((i) => i.review.due_date)).toEqual(["2026-12-16", "2026-12-17"]);
    expect(groups.later.map((i) => i.review.due_date)).toEqual(["2026-12-24"]);
    expect(groups.done.map((i) => i.review.due_date)).toEqual(["2026-12-20"]);
  });

  it("shows the same question on the same day once, from the learner's own session", () => {
    const sample = session("sample-maya", [review("2026-12-20")], "Maya");
    const own = session("mine", [review("2026-12-20")]);
    const { later } = queueGroups([sample, own], today);
    expect(later).toHaveLength(1);
    expect(later[0].session.id).toBe("mine");
    expect(later[0].copies.map((c) => c.session.id)).toEqual(["mine", "sample-maya"]);
  });

  it("keeps the same question on another day, or already done, as its own card", () => {
    const groups = queueGroups(
      [session("a", [review("2026-12-20")]), session("b", [review("2026-12-24"), review("2026-12-20", true)])],
      today,
    );
    expect(groups.later).toHaveLength(2);
    expect(groups.done).toHaveLength(1);
  });
});

describe("checking a review answer", () => {
  it("closes the idea with the check the results page uses, spelling forgiven", async () => {
    const res = await checkReviewAnswer(
      "biology-respiration",
      "glycolysis",
      "glucose gets split in the sitoplasm first. that is glycolisis",
    );
    expect(res?.outcome.status_after).toBe("mastered");
    expect(res?.hint).toBeTruthy();
  });

  it("keeps the idea open for an answer about something else", async () => {
    const res = await checkReviewAnswer("biology-respiration", "glycolysis", "I split my lunch with my friend.");
    expect(res?.outcome.status_after).not.toBe("mastered");
  });

  it("gives no verdict when the lesson or the idea is not in Marrow", async () => {
    expect(await checkReviewAnswer("retired-lesson", "glycolysis", "glucose splits in the cytoplasm")).toBeNull();
    expect(await checkReviewAnswer("biology-respiration", "retired-idea", "glucose splits in the cytoplasm")).toBeNull();
  });
});
