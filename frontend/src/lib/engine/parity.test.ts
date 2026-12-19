import { extractStudyPack } from "./extract";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Channel, SealedAudit } from "@/lib/api/types";
import { practiceId } from "@/lib/practice-id";
import { applyRepairs, auditRecall, bundledPacks, findPack, personas, spacedReviews } from "./index";

const REPO = new URL("../../../../", import.meta.url);

interface BenchmarkCase {
  id: string;
  study_pack_id: string;
  channel: Channel;
  recall_text: string;
  rigid_score: number;
  meaning_score: number;
  concept_status: Record<string, string>;
  blind_spot_ids: string[];
  rescued_tokens: [string, string, string][];
  anti_gaming_flags: string[];
}

const benchmark: { cases: BenchmarkCase[] } = JSON.parse(
  readFileSync(new URL("backend/evals/benchmark_report.json", REPO), "utf8"),
);

describe("every benchmark case gives the Python numbers", () => {
  it("has the cases", () => expect(benchmark.cases.length).toBeGreaterThanOrEqual(26));

  it.each(benchmark.cases.map((c) => [c.id, c] as const))("%s", (_, c) => {
    const report = auditRecall(findPack(c.study_pack_id)!, c.recall_text, c.channel, 50);
    expect({
      rigid_score: report.rigid_baseline.score,
      meaning_score: report.meaning_score,
      concept_status: Object.fromEntries(report.concept_results.map((i) => [i.concept_id, i.status])),
      blind_spot_ids: report.blind_spot_ids,
      rescued_tokens: report.rescued_tokens.map((t) => [t.learner_token, t.matched_term, t.rescue_reason]),
      anti_gaming_flags: report.anti_gaming_flags,
    }).toEqual({
      rigid_score: c.rigid_score,
      meaning_score: c.meaning_score,
      concept_status: c.concept_status,
      blind_spot_ids: c.blind_spot_ids,
      rescued_tokens: c.rescued_tokens,
      anti_gaming_flags: c.anti_gaming_flags,
    });
  });
});

function sealedFor(personaId: string): SealedAudit {
  const persona = personas().find((p) => p.id === personaId)!;
  const pack = findPack(persona.study_pack_id)!;
  const report = auditRecall(pack, persona.recall_text, persona.channel, persona.jol_confidence);
  const repair = { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] };
  return { pack, lesson_source: "bundled", report, repair };
}

describe("personas", () => {
  it("Maya: 19 -> 85, then one repair reaches 100", () => {
    const sealed = sealedFor("maya");
    const { report } = sealed;
    expect([report.rigid_baseline.score, report.meaning_score]).toEqual([19, 85]);
    expect(report.audit_id).toMatch(/^[0-9a-f]{12}$/);
    expect(report.rigid_baseline.verdict_summary).toBe(
      "Marked 6 misspelled or translated words as missing: “mitokndria”, “pwrhouse”, “gluksa”, “0xygen”, “watr” and 1 more.",
    );
    expect(report.tts_summary).toBe(
      "Marrow found the key terms of 4 of 5 ideas, for a score of 85 percent. " +
        "A strict spelling grader would give 19 percent. " +
        "Next, answer this question: What happens to glucose in the cytoplasm, before the mitochondria?",
    );
    expect(report.concept_results[0].plain_feedback).toBe(
      "You used the key terms of this idea. Marrow read “gluksa” as “glucose”.",
    );
    expect(report.causal_links_matched).toEqual(["fuel-makes-atp"]);
    expect(report.calibration.band).toBe("underconfident");

    const repaired = applyRepairs(sealed, [
      {
        concept_id: "glycolysis",
        answer_text: "glucose gets split in the sitoplasm first. that is glycolisis",
      },
    ]);
    expect(repaired.sealed.repair).toEqual({
      covered: {
        inputs: [],
        mitochondria: [],
        "atp-energy": [],
        "waste-products": [],
        glycolysis: ["cytoplasm", "glycolysis"],
      },
      updated_score: 100,
      score_gain: 15,
      repaired_ids: ["glycolysis"],
      explained: [],
    });
    const [outcome] = repaired.outcomes;
    expect([outcome.repaired, outcome.status_before, outcome.status_after]).toEqual([
      true,
      "blind_spot",
      "mastered",
    ]);
    expect(outcome.feedback).toBe(
      "Your answer matches the lesson check. Marrow read “sitoplasm” as “cytoplasm”.",
    );
    expect(new Set(outcome.rescued_tokens.map((t) => t.learner_token))).toEqual(
      new Set(["sitoplasm", "glycolisis"]),
    );
  });

  it("Budi: 43 -> 92 with nine Indonesian words read", () => {
    const { report } = sealedFor("budi");
    expect([report.rigid_baseline.score, report.meaning_score]).toEqual([43, 92]);
    expect(report.rescued_tokens).toHaveLength(9);
    expect(report.rescued_tokens.every((t) => t.rescue_reason === "bilingual_codeswitch")).toBe(true);
  });

  it("Sam: 64 = 64 with two blind spots, repaired in two rounds to 79", () => {
    const sealed = sealedFor("sam");
    expect([sealed.report.rigid_baseline.score, sealed.report.meaning_score]).toEqual([64, 64]);
    expect(sealed.report.blind_spot_ids).toEqual(["judicial", "purpose"]);
    expect(sealed.report.rigid_baseline.verdict_summary).toBe(
      "No spelling penalties: the key terms you wrote match the answer key exactly.",
    );

    const first = applyRepairs(sealed, [{ concept_id: "judicial", answer_text: "the courts decide" }]);
    // Naming the courts does not say what they do: the idea stays open and earns nothing yet.
    expect(first.outcomes[0].status_after).toBe("blind_spot");
    expect(first.outcomes[0].feedback).toBe(
      "You named a key term. Now answer the question in a sentence: What do the courts do with the laws?",
    );
    expect(first.sealed.repair.updated_score).toBe(64);

    const second = applyRepairs(first.sealed, [
      { concept_id: "judicial", answer_text: "they interpret the constitution" },
    ]);
    expect(second.outcomes[0].status_after).toBe("mastered");
    expect(second.sealed.repair.updated_score).toBe(79);
    expect(second.sealed.repair.repaired_ids).toEqual(["judicial"]);
  });

  it("rejects a repair for an idea the lesson does not have", () => {
    expect(() =>
      applyRepairs(sealedFor("maya"), [{ concept_id: "photosynthesis", answer_text: "plants" }]),
    ).toThrow("This lesson has no idea called 'photosynthesis'.");
  });
});

describe("bundled data", () => {
  it("provides Indonesian questions and hints for every bundled idea", () => {
    for (const pack of bundledPacks()) {
      for (const idea of pack.concepts) {
        const translation = practiceId.get(idea.micro_check.prompt);
        expect(translation?.prompt).toBeTruthy();
        expect(translation?.hint).toBeTruthy();
      }
    }
  });

  const backend = new URL("backend/app/demo/data/", REPO);
  const frontend = new URL("frontend/src/lib/demo/data/", REPO);
  const files = [
    "personas.json",
    "practice_rules.json",
    ...readdirSync(new URL("packs/", backend)).map((name) => `packs/${name}`),
  ];

  it.each(files)("%s is a byte-for-byte copy of the backend file", (name) => {
    expect(readFileSync(new URL(name, frontend))).toEqual(readFileSync(new URL(name, backend)));
  });

  it("ships every backend lesson, in the backend catalog order", () => {
    expect(readdirSync(new URL("packs/", frontend)).sort()).toEqual(
      readdirSync(new URL("packs/", backend)).sort(),
    );
    expect(bundledPacks().map((p) => p.id)).toEqual([
      "biology-respiration",
      "civics-checks-balances",
      "physics-ohms-law",
    ]);
  });
});

interface PracticeCase {
  id: string;
  persona?: string;
  pack?: string;
  recall?: string;
  concept: string;
  answer?: string;
  answers?: string[];
  score_after: number;
  status_after: string;
}

interface ChallengeCases {
  repairs: PracticeCase[];
  listed: PracticeCase[];
  sequences: PracticeCase[];
  recalls: {
    id: string;
    pack: string;
    recall: string;
    meaning: number;
    flags?: string[];
    key_terms_found: string[];
    conflicts: string[];
    reviews: number;
  }[];
}

const challenge: ChallengeCases = JSON.parse(
  readFileSync(new URL("backend/evals/challenge_cases.json", REPO), "utf8"),
);

const pythonOutcomes: Record<string, unknown> = JSON.parse(
  readFileSync(new URL("backend/evals/challenge_outcomes.json", REPO), "utf8"),
);

describe("answers picked to break the grader get the Python verdicts", () => {
  const start = (c: PracticeCase): SealedAudit => {
    if (c.persona) return sealedFor(c.persona);
    const pack = findPack(c.pack!)!;
    return {
      pack,
      lesson_source: "bundled",
      report: auditRecall(pack, c.recall!, "keyboard", 75),
      repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [], explained: [] },
    };
  };
  const practice = [...challenge.repairs, ...challenge.listed, ...challenge.sequences];

  // Score, status, terms, rescued words and the feedback sentence, all as Python wrote them.
  it.each(practice.map((c) => [c.id, c] as const))("practice %s", (_, c) => {
    let sealed = start(c);
    let outcomes: ReturnType<typeof applyRepairs>["outcomes"] = [];
    for (const text of c.answers ?? [c.answer!]) {
      ({ sealed, outcomes } = applyRepairs(sealed, [{ concept_id: c.concept, answer_text: text }]));
    }
    expect([sealed.repair.updated_score, outcomes[0].status_after]).toEqual([c.score_after, c.status_after]);
    expect(outcomes[0].feedback.startsWith("Your answer matches")).toBe(outcomes[0].status_after === "mastered");
    expect({ repair: sealed.repair, outcome: outcomes[0] }).toEqual(pythonOutcomes[c.id]);
  });

  it.each(challenge.recalls.map((c) => [c.id, c] as const))("recall %s", (_, c) => {
    const pack = findPack(c.pack)!;
    const report = auditRecall(pack, c.recall, "keyboard", 75);
    if (c.flags) expect(report.anti_gaming_flags).toEqual(c.flags);
    const sealed: SealedAudit = {
      pack,
      lesson_source: "bundled",
      report,
      repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
    };
    expect({
      meaning: report.meaning_score,
      key_terms_found: report.concept_results.filter((i) => i.status === "mastered").map((i) => i.concept_id),
      conflicts: report.concept_results.filter((i) => i.conflict).map((i) => i.concept_id),
      reviews: spacedReviews(sealed, "2026-12-16").length,
    }).toEqual({ meaning: c.meaning, key_terms_found: c.key_terms_found, conflicts: c.conflicts, reviews: c.reviews });
  });

  it("listed key words stay open until explained", () => {
    const pack = findPack("biology-respiration")!;
    const report = auditRecall(
      pack,
      "glucose oxygen mitochondria powerhouse energy ATP carbon dioxide water glycolysis cytoplasm split",
      "keyboard",
      75,
    );
    expect(report.concept_results.every((i) => i.status === "partial")).toBe(true);
    const start: SealedAudit = {
      pack,
      lesson_source: "bundled",
      report,
      repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
    };
    const answer = { concept_id: "mitochondria", answer_text: "The mitochondria release most of the energy." };
    const { sealed, outcomes } = applyRepairs(start, [answer]);
    expect([outcomes[0].status_before, outcomes[0].repaired]).toEqual(["partial", true]);
    expect([sealed.repair.explained, sealed.repair.repaired_ids, sealed.repair.updated_score]).toEqual([
      ["mitochondria"],
      ["mitochondria"],
      50,
    ]);
    expect(applyRepairs(sealed, [answer]).outcomes[0].status_before).toBe("mastered");
  });
});

const notePairs: {title: string; raw: string; correct: string; reversed: string; controls?: string[]}[] =
  JSON.parse(readFileSync(new URL("backend/evals/notes_relations.json", REPO), "utf8"));

it.each(notePairs)("checks reversed relationships from notes: $title", (testCase) => {
  const {pack} = extractStudyPack(testCase.title, testCase.raw);
  const correct = auditRecall(pack, testCase.correct, "keyboard", 70);
  const wrong = auditRecall(pack, testCase.reversed, "keyboard", 70);
  expect(correct.meaning_score).toBe(100);
  expect(correct.concept_results.some((c) => c.conflict)).toBe(false);
  expect(wrong.concept_results.every((c) => c.conflict)).toBe(true);
  expect([wrong.meaning_score, wrong.rigid_baseline.score]).toEqual([0, 0]);
  // Synonyms, passive sentences and equivalent comparisons stay right.
  for (const text of testCase.controls ?? []) {
    expect(auditRecall(pack, text, "keyboard", 70).concept_results.some((c) => c.conflict)).toBe(false);
  }
});
