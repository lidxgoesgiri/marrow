import { describe, expect, it } from "vitest";

import { auditRecall, findPack } from "@/lib/engine";
import { feedbackId } from "@/lib/feedback-id";
import { tidyReading } from "@/lib/ocr";

describe("Indonesian feedback", () => {
  const physics = findPack("physics-ohms-law")!;
  const recalls = [
    "If the resistance goes up, the current goes down.",
    "When the resistance goes up, the current goes up too.",
    "Resistance and current are linked in a circuit.",
    "Voltige is the push that drives the curent. Curent is a flow of charge.",
    "I like pizza and football and long walks by the sea.",
  ];

  it("translates every sentence the engine writes for an idea", () => {
    for (const recall of recalls) {
      for (const item of auditRecall(physics, recall, "keyboard", 50).concept_results) {
        const [lead, lesson] = feedbackId(item.plain_feedback);
        expect(lead, item.plain_feedback).not.toBe("");
        expect(item.plain_feedback.endsWith(lesson)).toBe(true);
      }
    }
  });

  it("keeps the lesson's own sentence apart from the translated one", () => {
    expect(feedbackId("Not in your recall yet. Voltage is the push.")).toEqual([
      "Belum ada di jawabanmu.",
      "Voltage is the push.",
    ]);
    expect(feedbackId("You mentioned resistance and current. Part of this idea is still missing. Ask yourself: Why?")[0]).toBe(
      "Kamu menyebut resistance dan current. Sebagian gagasan ini masih kurang. Tanyakan pada dirimu:",
    );
  });

  it("translates repair outcomes", () => {
    for (const text of [
      "Fixed. You now cover every part of this idea.",
      "Closer. Part of this idea is still missing. Hint: Look again.",
      "Not yet. Hint: Look again.",
    ]) {
      expect(feedbackId(text)[0]).not.toBe("");
    }
  });
});

describe("on-device photo transcript", () => {
  it("drops stray marks and keeps note symbols", () => {
    expect(tidyReading("| mitokndria = pwrhouse of the sel. } -\ngluksa + Oxygen —> atp + co2 + watr. \\\n~\nthe sel can gro. NN")).toBe(
      "mitokndria = pwrhouse of the sel.\ngluksa + Oxygen —> atp + co2 + watr.\nthe sel can gro. NN",
    );
  });
});
