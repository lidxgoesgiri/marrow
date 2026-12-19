import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SealedAudit, StudyPack } from "@/lib/api/types";
import { auditRecall } from "./audit";
import { extractStudyPack } from "./extract";
import { applyRepairs } from "./repair";

// The same notes and the same expected packs as backend/app/study/study_test.py.
interface Case {
  name: string;
  title: string;
  subject?: string;
  /** Plain text, or [text, times] pieces for inputs too long to write out. */
  raw_text: string | [string, number][];
  /** Fill-in answers, each [idea index, answer], checked after one first recall of the notes. */
  practice?: { recall: string; answers: [number, string][] };
  expected: unknown;
}

const cases: Case[] = JSON.parse(
  readFileSync(new URL("../../../../backend/app/study/extract_cases.json", import.meta.url), "utf8"),
);

/** Status, score and feedback for each fill-in answer, after a first recall of the notes. */
function practiced(pack: StudyPack, practice: NonNullable<Case["practice"]>) {
  const sealed: SealedAudit = {
    pack,
    lesson_source: "learner_notes",
    report: auditRecall(pack, practice.recall, "keyboard", 50),
    repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [], explained: [] },
  };
  return practice.answers.map(([index, text]) => {
    const { sealed: repaired, outcomes } = applyRepairs(sealed, [
      { concept_id: pack.concepts[index].id, answer_text: text },
    ]);
    return [outcomes[0].status_after, repaired.repair.updated_score, outcomes[0].feedback];
  });
}

function outcome(c: Case) {
  const raw = typeof c.raw_text === "string" ? c.raw_text : c.raw_text.map(([text, times]) => text.repeat(times)).join("");
  let built: ReturnType<typeof extractStudyPack>;
  try {
    built = extractStudyPack(c.title, raw, c.subject);
  } catch (err) {
    return { error: (err as Error).message };
  }
  const { pack, warnings } = built;
  return {
    id: pack.id,
    subject: pack.subject,
    concepts: pack.concepts.map((k) => [k.id, k.key_terms.map((t) => t.term), k.micro_check.prompt, k.micro_check.plain_hint]),
    links: (pack.causal_links ?? []).map((l) => l.id),
    warnings,
    ...(c.practice && { practice: practiced(pack, c.practice) }),
  };
}

describe("notes become the same pack as on the server", () => {
  it("has the cases", () => expect(cases.length).toBeGreaterThanOrEqual(20));

  it.each(cases.map((c) => [c.name, c] as const))("%s", (_, c) => {
    expect(outcome(c)).toEqual(c.expected);
  });
});
