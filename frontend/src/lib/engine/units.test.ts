// Unit checks ported from backend normalize_test.py, audit_test.py and study_test.py.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { StudyPack } from "@/lib/api/types";
import { applyRepairs, auditRecall, buildProofHtml, extractStudyPack, findPack, spacedReviews } from "./index";
import { log, sha256Hex } from "./extract";
import {
  classify,
  contentTokens,
  osaDistance,
  sentenceSpans,
  skeleton,
  soundsLike,
  stem,
  tokenize,
  translate,
} from "./normalize";

describe("normalize", () => {
  it("drops contraction fragments but keeps won and Ohm's law", () => {
    const text = "don't isn’t won't can’t didn't doesn’t won Ohm's law";
    expect(contentTokens(tokenize(text)).map((t) => t.norm)).toEqual(["won", "ohm", "law"]);
  });

  it("folds diacritics and keeps the original offsets", () => {
    const text = "Oxígeno + CO₂";
    const tokens = tokenize(text);
    expect(tokens.map((t) => t.norm)).toEqual(["oxigeno", "co2"]);
    expect(text.slice(tokens[0].start, tokens[0].end)).toBe("Oxígeno");
  });

  it("keeps the OCR pipe inside a word and formula letters as content words", () => {
    expect(tokenize("ce|l").map((t) => t.norm)).toEqual(["ce|l"]);
    expect(contentTokens(tokenize("The cell is a unit of life")).map((t) => t.norm)).toEqual([
      "cell",
      "unit",
      "life",
    ]);
    expect(contentTokens(tokenize("V = I x R")).map((t) => t.norm)).toEqual(["v", "i", "x", "r"]);
  });

  it.each([
    ["branches", "branch"],
    ["cells", "cell"],
    ["processes", "process"],
    ["causes", "cause"],
    ["glycolysis", "glycolysis"],
    ["glass", "glass"],
    ["gas", "gas"],
  ])("stems %s to %s", (word, expected) => expect(stem(word)).toBe(expected));

  it("splits sentences on end punctuation but not on commas", () => {
    const text = "kalau resistance naik, current turun. Next idea!";
    expect(sentenceSpans(text).map(([s, e]) => text.slice(s, e).trim())).toEqual([
      "kalau resistance naik, current turun.",
      "Next idea!",
    ]);
  });

  it("counts an adjacent swap as one edit and stops past the limit", () => {
    expect(osaDistance("glucose", "gulcose", 3)).toBe(1);
    expect(osaDistance("mitochondria", "banana", 2)).toBe(3);
  });

  it.each([
    ["mitokndria", "mitochondria"],
    ["gluksa", "glucose"],
    ["oksigen", "oxygen"],
    ["enrgy", "energy"],
    ["sitoplasm", "cytoplasm"],
    ["resistencia", "resistance"],
    ["legislatif", "legislative"],
  ])("sound skeleton of %s matches %s", (learner, target) =>
    expect(skeleton(learner)).toBe(skeleton(target)),
  );

  it("translates Indonesian and Spanish words but not English words or false friends", () => {
    expect(["sel", "hambatan", "corriente", "arusnya"].map(translate)).toEqual([
      "cell",
      "resistance",
      "current",
      "current",
    ]);
    expect(translate("cell")).toBeNull();
    expect(translate("air")).toBeNull();
    expect(translate("constructor")).toBeNull();
  });

  it.each([
    ["glucose", "glucose", "exact"],
    ["gluc0se", "glucose", "ocr_noise_fix"],
    ["rnitochondria", "mitochondria", "ocr_noise_fix"],
    ["m1tochondria", "mitochondria", "ocr_noise_fix"],
    ["ce|l", "cell", "ocr_noise_fix"],
    ["02", "o2", "ocr_noise_fix"],
    ["mitokndria", "mitochondria", "phonetic_match"],
    ["gucose", "glucose", "edit_distance"],
    ["lgucose", "glucose", "edit_distance"],
    // Sound-alike plurals, "f" for "ph", and long words spelled by sound.
    ["lawz", "law", "phonetic_match"],
    ["lawes", "law", "phonetic_match"],
    ["leaf", "leave", "phonetic_match"],
    // The same sound, another word.
    ["brake", "break", "phonetic_match"],
    ["fizic", "physic", "phonetic_match"],
    ["chlorofil", "chlorophyll", "phonetic_match"],
    ["mytokondreea", "mitochondria", "phonetic_match"],
    ["graf", "graph", "edit_distance"],
  ])("classifies %s as %s: %s", (learner, target, reason) =>
    expect(classify(learner, target)).toBe(reason),
  );

  it("drops a w that ends a vowel from the sound skeleton", () => {
    expect(skeleton("glukows")).toBe(skeleton("glucose"));
    expect(skeleton("pwrhouse")).toBe(skeleton("powerhouse"));
  });

  it("accepts a matching translation", () => {
    expect(classify("agua", "water", "water")).toBe("bilingual_codeswitch");
  });

  it.each([
    ["atb", "atp"],
    ["well", "cell"],
    ["banana", "glucose"],
    ["o", "oxygen"],
    ["increase", "decrease"],
    // A long sound-alike still needs the right first letter.
    ["sightoplasm", "cytoplasm"],
    ["lawn", "law"],
    // A short word two letters shorter is another word, not a typo.
    ["make", "market"],
    ["take", "takeoff"],
  ])("rejects %s as %s", (learner, target) => expect(classify(learner, target)).toBeNull());

  it.each([
    ["it brakes into too peices", "too", "two"],
    ["it gets split into to pyruvate", "to", "two"],
    ["it splits to pieces", "to", "two"],
    ["no branch gets to powerful", "to", "too"],
    ["This stops won branch from becoming two powerful.", "won", "one"],
    ["This stops won branch from becoming two powerful.", "two", "too"],
    ["They won a prize", "won", null],
    ["They won’t branch out", "won", null],
    ["It becomes two molecules", "two", null],
    ["one branch geting to powerful", "to", "too"],
    // A preposition, a word "too" does not go with, or a count of something else.
    ["glucose goes to the cells", "to", null],
    ["glucose is converted to pyruvate", "to", null],
    ["power goes to powerful people", "to", null],
    ["power going to powerful people", "to", null],
    ["no branch gets to vote", "to", null],
    ["no branch gets too powerful", "too", null],
    ["too much power", "too", null],
  ])("reads %s with %s as %s", (text, word, read) => {
    const tokens = tokenize(text);
    const i = tokens.findIndex((t) => t.norm === word);
    expect(soundsLike(tokens, i, (after) => after.norm === "powerful")).toBe(read);
  });
});

const tiny: StudyPack = {
  id: "tiny-respiration",
  title: "Respiration basics",
  subject: "Biology",
  reading_level: "Grade 8",
  source_text:
    "Cells take in glucose and oxygen. The mitochondria release energy stored as ATP. " +
    "Carbon dioxide and water are waste.",
  concepts: [
    {
      id: "inputs",
      label: "Glucose and oxygen go in",
      plain_definition: "Cells use glucose and oxygen.",
      weight: 2,
      key_terms: [
        { term: "glucose", aliases: ["sugar"] },
        { term: "oxygen", aliases: ["o2"] },
      ],
      micro_check: {
        prompt: "Which two things does a cell take in?",
        plain_hint: "A sugar called glucose, and oxygen.",
      },
    },
    {
      id: "mitochondria",
      label: "Mitochondria release energy",
      plain_definition: "The mitochondria release the energy.",
      weight: 2,
      key_terms: [{ term: "mitochondria", aliases: ["powerhouse"] }],
      micro_check: {
        prompt: "Where is the energy released?",
        plain_hint: "In the mitochondria, the powerhouse of the cell.",
      },
    },
    {
      id: "waste",
      label: "Carbon dioxide and water are waste",
      plain_definition: "Carbon dioxide and water are left over.",
      weight: 1,
      key_terms: [{ term: "carbon dioxide", aliases: ["co2"] }, { term: "water" }],
      micro_check: {
        prompt: "What two waste products are left over?",
        plain_hint: "Carbon dioxide, which you breathe out, and water.",
      },
    },
  ],
  causal_links: [
    {
      id: "fuel-to-energy",
      cause_concept_id: "inputs",
      effect_concept_id: "mitochondria",
      description: "Glucose and oxygen let the mitochondria release energy.",
    },
  ],
  is_synthetic: true,
};
const run = (text: string, jol = 50) => auditRecall(tiny, text, "keyboard", jol);

describe("audit", () => {
  it("keeps the explanation after an unsure clause", () => {
    const report = run("I don’t understand glucose and oxygen, but the mitochondria release energy.");
    expect(report.concept_results.find((c) => c.concept_id === "inputs")?.status).toBe("blind_spot");
    expect(report.concept_results.find((c) => c.concept_id === "mitochondria")?.status).toBe("mastered");
  });

  it("scores correct spelling the same on both graders", () => {
    const report = run(
      "Cells take glucose and oxygen to the mitochondria, which leave carbon dioxide and water.",
    );
    expect([report.meaning_score, report.rigid_baseline.score, report.rescued_tokens]).toEqual([
      100,
      100,
      [],
    ]);
  });

  it("rescues misspellings the strict grader penalizes", () => {
    const report = run("the mitokndria use gluksa and oxigen, then make co2 and water");
    expect(report.rescued_tokens.map((t) => [t.learner_token, t.rescue_reason])).toContainEqual([
      "mitokndria",
      "phonetic_match",
    ]);
    expect(report.rigid_baseline.penalized_tokens).toContain("mitokndria");
    expect(report.meaning_score).toBe(100);
  });

  it("weights covered key terms and quotes the learner's own sentence", () => {
    expect(run("glucose and oxygen go into the mitochondria").meaning_score).toBe(80);
    const report = run(
      "Glucose and oxygen go in. The mitokndria is the powerhouse! co2 and water leave.",
    );
    expect(report.concept_results[1].evidence_quote).toBe("The mitokndria is the powerhouse!");
  });

  it("needs both ideas and a connector in one sentence for a causal link", () => {
    expect(
      run("glucose and oxygen make the mitochondria release energy. co2 and water leave.")
        .causal_links_matched,
    ).toEqual(["fuel-to-energy"]);
    expect(
      run("we have glucose and oxygen. the mitochondria are there. co2 and water leave the cell.")
        .causal_links_matched,
    ).toEqual([]);
  });

  it("caps blank, short, keyword-list and copied recalls", () => {
    const blank = run("   ");
    expect([blank.meaning_score, blank.anti_gaming_flags]).toEqual([0, ["too_short_to_verify"]]);
    expect(run("glucose oxygen mitochondria").meaning_score).toBe(15);
    const list = run("Notes: glucose, oxygen, mitochondria, co2, water");
    expect([list.meaning_score, list.rigid_baseline.score, list.anti_gaming_flags]).toEqual([
      50,
      50,
      ["keyword_list_without_explanation"],
    ]);
    expect(run("glucose + oxygen -> mitochondria + co2 + water").anti_gaming_flags).not.toContain(
      "keyword_list_without_explanation",
    );
    expect(run("If the glucose goes up, the oxygen goes down.").anti_gaming_flags).not.toContain(
      "keyword_list_without_explanation",
    );
    const copy = run(tiny.source_text);
    expect([copy.meaning_score, copy.rigid_baseline.score]).toEqual([0, 0]);
    expect(copy.anti_gaming_flags).toContain("copied_from_lesson");
  });

  it("does not count an antonym or one word of a two-word term", () => {
    const physics = auditRecall(
      findPack("physics-ohms-law")!,
      "Voltage is the push that drives current. Resistance slows the current. " +
        "V = I x R. With more resistance the current increases.",
      "keyboard",
      50,
    );
    expect(physics.concept_results.find((c) => c.concept_id === "inverse")!.missing_terms).toContain(
      "decreases",
    );
    expect(physics.meaning_score).toBe(physics.rigid_baseline.score);
    const civics = auditRecall(
      findPack("civics-checks-balances")!,
      "The president is powerful and the courts are strong.",
      "keyboard",
      50,
    );
    expect(civics.blind_spot_ids).toContain("purpose");
  });

  it("keeps rescued word lists at 30", () => {
    const letters = "abcdefghijklmnopqrstuvwxyz";
    const words = Array.from({ length: 250 }, (_, i) => {
      const word = [..."resistance"];
      const j = i % 9;
      [word[j], word[j + 1]] = [word[j + 1], word[j]];
      return word.join("") + letters[i % 26] + letters[Math.floor(i / 26) % 26];
    });
    const report = auditRecall(
      findPack("physics-ohms-law")!,
      words.join(" ").slice(0, 3000),
      "keyboard",
      50,
    );
    expect(report.rescued_tokens.length).toBeLessThanOrEqual(30);
    expect(report.concept_results.every((c) => c.rescued_tokens.length <= 30)).toBe(true);
  });
});

describe("extractStudyPack", () => {
  const NOTES =
    "Photosynthesis is how plants make their own food. Plants take in sunlight, water, and " +
    "carbon dioxide. Chlorophyll in the leaves captures the sunlight. The plant turns the water " +
    "and carbon dioxide into glucose, which stores energy. Oxygen is released as a waste product, " +
    "so plants give us the oxygen we breathe.";

  const CLOZE_NOTES = NOTES.replace(
    "Oxygen is released as a waste product, so plants give us the oxygen we breathe.",
    "Oxygen is released into the air as a by-product.",
  );
  const clozeIdea = (pack: StudyPack) => pack.concepts.find((c) => c.micro_check.prompt.includes("by-product"))!;

  it("gives a fill-in question a hint that does not give the answer away", () => {
    const idea = clozeIdea(extractStudyPack("Photosynthesis", CLOZE_NOTES).pack);
    // "product" of "by-product" names nothing of its own, so it stays in the sentence.
    expect(idea.micro_check.prompt.endsWith("“[blank] is released into the air as a by-product.”")).toBe(true);
    expect(idea.micro_check.plain_hint).toBe("The missing word starts with “o”.");
  });

  it("lets a fill-in answer repeat the words around the blanks", () => {
    const { pack } = extractStudyPack("Photosynthesis", CLOZE_NOTES);
    const report = auditRecall(pack, "Plants make their own food from sunlight.", "keyboard", 50);
    const sealed = {
      pack,
      lesson_source: "learner_notes" as const,
      report,
      repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
    };
    const idea = clozeIdea(pack);
    const practice = (text: string) => applyRepairs(sealed, [{ concept_id: idea.id, answer_text: text }]).outcomes[0];
    expect(practice("Oxygen is released into the air as a by-product.").status_after).toBe("mastered");
    const wrong = practice("Carbon dioxide is released into the air.");
    expect(wrong.status_after).not.toBe("mastered");
    expect(wrong.feedback.toLowerCase()).not.toContain("oxygen");
  });

  it("builds the same pack as the backend", () => {
    const { pack, warnings } = extractStudyPack("Photosynthesis", NOTES);
    expect(pack.id).toBe("notes-photosynthesis-263b4156");
    expect(pack.concepts.map((c) => [c.id, c.key_terms.map((k) => k.term)])).toEqual([
      ["photosynthesis", ["photosynthesis", "food"]],
      ["carbon-dioxide", ["carbon dioxide", "sunlight"]],
      ["chlorophyll", ["chlorophyll", "leaves"]],
      ["plants", ["plants", "water"]],
      ["oxygen", ["oxygen", "waste"]],
    ]);
    expect(pack.concepts[0]).toEqual({
      id: "photosynthesis",
      label: "Photosynthesis is how plants make their own food",
      plain_definition: "Photosynthesis is how plants make their own food.",
      weight: 2,
      key_terms: [
        { term: "photosynthesis", aliases: [] },
        { term: "food", aliases: [] },
      ],
      micro_check: {
        prompt: "What is missing here? Answer in your own words: “[blank] is how plants make their own [blank].”",
        // The hint helps without handing over the answer the question asks for.
        plain_hint: "The missing words start with “p” and “f”.",
      },
    });
    expect(pack.causal_links?.map((l) => l.id)).toEqual([
      "photosynthesis-to-plants",
      "carbon-dioxide-to-plants",
      "plants-to-oxygen",
    ]);
    expect([pack.is_synthetic, warnings]).toEqual([false, []]);
    expect(extractStudyPack("Photosynthesis", NOTES)).toEqual({ pack, warnings });
  });

  it("breaks weight ties like Python's correctly rounded math.log", () => {
    // 2 * log(9) == 4 * log(3) in Python; V8's Math.log(3) is one unit low and would rank
    // "zircon" first.
    expect(log(3)).toBe(1.0986122886681098);
    expect(2 * log(9)).toBe(4 * log(3));
    const notes =
      "The zircon sits near the basalt, and the zircon glows. The basalt forms thick layers. " +
      "A basalt cliff holds a basalt cave. Rivers carry fine sand downstream. Glaciers grind " +
      "mountains into gravel. Volcanoes release molten lava. Wind shapes desert dunes slowly. " +
      "Fossils record ancient life forms. Earthquakes shake tectonic plates often.";
    const { pack } = extractStudyPack("Rocks", notes);
    expect(pack.id).toBe("notes-rocks-291e2044");
    expect(pack.concepts[0].key_terms.map((k) => k.term)).toEqual(["basalt", "zircon"]);
  });

  it("rejects notes that are too short, and never makes a key term over 60 characters", () => {
    expect(() => extractStudyPack("Tiny", "Plants grow.")).toThrow(/Paste at least three/);
    const long = "z".repeat(61);
    const { pack } = extractStudyPack(
      "Long words",
      `The ${long} is the main idea of this lesson. Every ${long} needs water and light. ` +
        `A ${long} grows in soil near rivers. Farmers protect each ${long} from insects.`,
    );
    expect(pack.concepts.flatMap((c) => c.key_terms).every((k) => k.term.length <= 60)).toBe(true);
  });

  it.each(["", "abc", "é𐐀 notes", "x".repeat(200)])("hashes %j like node:crypto", (text) => {
    expect(sha256Hex(text)).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
  });
});

// Ported from backend audit_test.py and repair_test.py: same inputs, same sentences.
describe("honest feedback", () => {
  const physics = findPack("physics-ohms-law")!;
  const biology = findPack("biology-respiration")!;
  const audit = (pack: StudyPack, text: string) => auditRecall(pack, text, "keyboard", 50);
  const idea = (pack: StudyPack, text: string, id: string) =>
    audit(pack, text).concept_results.find((c) => c.concept_id === id)!;
  const sealedFor = (pack: StudyPack, text: string) => ({
    pack,
    lesson_source: "bundled" as const,
    report: audit(pack, text),
    repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
  });

  it("neither praises a paste nor claims ideas that were missed in the confidence check", () => {
    expect(auditRecall(biology, biology.source_text, "keyboard", 20).calibration.band).toBe("overconfident");
    const text = "The mitochondria are the powerhouse that releases energy for the cell.";
    const calibration = auditRecall(biology, text, "keyboard", 5).calibration;
    expect(calibration.band).toBe("underconfident");
    expect(calibration.plain_advice).not.toContain("core ideas");
  });

  it("does not call a short Indonesian sentence with a verb a keyword list", () => {
    const text = "DPR membuat undang-undang dan presiden menjalankan undang-undang.";
    expect(audit(findPack("civics-checks-balances")!, text).anti_gaming_flags).toEqual([]);
  });

  it("needs the cause first for a causal link unless the sentence says from or by", () => {
    expect(audit(biology, "ATP turns into glucose and oxygen.").causal_links_matched).toEqual([]);
    for (const text of ["Glucose and oxygen turn into ATP.", "ATP is made from glucose and oxygen."]) {
      expect(audit(biology, text).causal_links_matched).toEqual(["fuel-makes-atp"]);
    }
  });

  it("masters nothing from a pasted lesson and reviews every idea", () => {
    const sealed = sealedFor(biology, biology.source_text);
    const report = sealed.report;
    expect([report.anti_gaming_flags, report.meaning_score]).toEqual([["copied_from_lesson"], 0]);
    expect(new Set(report.concept_results.map((c) => c.status))).toEqual(new Set(["blind_spot"]));
    expect(report.rescued_tokens).toEqual([]);
    expect(report.concept_results[0].plain_feedback).toBe(
      "This matches the lesson word for word, so it does not count yet. Explain it in your own words.",
    );
    expect(spacedReviews(sealed, "2026-12-16")).toHaveLength(2 * biology.concepts.length);
    expect(buildProofHtml(sealed, null, "1970-01-01")).not.toContain("Mastered");
  });

  it("never reads a word the lesson uses as a typo of a key term", () => {
    const text = "Electric things are fun and my teacher explains them very nicely.";
    expect(audit(physics, text).rescued_tokens).toEqual([]);
  });

  it("gives a backwards relationship nothing for that idea", () => {
    const report = audit(physics, "When the resistance goes up, the current goes up too.");
    const inverse = report.concept_results.find((c) => c.concept_id === "inverse")!;
    expect([inverse.status, inverse.matched_terms]).toEqual(["blind_spot", []]);
    expect(inverse.plain_feedback).toBe(
      "Check this idea: your answer goes against the lesson. " +
        "If the voltage stays the same and the resistance goes up, the current goes down.",
    );
    expect([report.rigid_baseline.score, report.meaning_score, report.causal_links_matched]).toEqual([26, 26, []]);
  });

  it.each([
    "If the resistance goes up, the current goes down.",
    "More resistance does not mean more current.",
    "More resistance doesn't mean more current.",
    "More and more resistance makes the current weaker.",
    "The current is decreasing when the resistance gets higher and higher.",
    "When the voltage goes up and the resistance stays the same, the current goes up.",
  ])("does not call %j backwards", (text) => {
    expect(idea(physics, text, "inverse").plain_feedback).not.toMatch(/^Check/);
  });

  it("asks a question instead of naming the missing word", () => {
    expect(idea(physics, "Resistance and current are linked in a circuit.", "inverse").plain_feedback).toBe(
      "You mentioned resistance and current. Part of this idea is still missing. Ask yourself: " +
        "If the voltage stays the same and the resistance goes up, what happens to the current?",
    );
  });

  it("does not claim matches when nothing matched, and quotes the fullest sentence", () => {
    expect(audit(physics, "I like pizza and football and long walks by the sea.").rigid_baseline.verdict_summary).toBe(
      "No key terms from the answer key were found in this recall.",
    );
    const text = "Current is a thing. Voltage equals current multiplied by resistance in a circuit.";
    expect(idea(physics, text, "ohms-law").evidence_quote).toMatch(/^Voltage equals/);
  });

  it("is not excused by a reason given after the backwards claim", () => {
    const report = audit(physics, "Adding more resistance makes more current flow because voltage pushes harder.");
    const byId = (id: string) => report.concept_results.find((c) => c.concept_id === id)!;
    expect(byId("inverse").plain_feedback.startsWith("Check this idea")).toBe(true);
    expect(byId("voltage").status).toBe("mastered");
  });

  it("does not call text without any key term a keyword list", () => {
    const report = audit(physics, "asdf qwer zxcv hjkl uiop bnm");
    expect(report.meaning_score).toBe(0);
    expect(report.anti_gaming_flags).toEqual([]);
  });

  it("does not count a backwards repair answer", () => {
    const { outcomes } = applyRepairs(sealedFor(physics, "Voltage is the push that drives things."), [
      { concept_id: "inverse", answer_text: "more resistance means the current goes up, more current" },
    ]);
    expect(outcomes[0].status_after).toBe("blind_spot");
    expect(outcomes[0].feedback).toMatch(/^Check this idea/);
  });
});

describe("an idea counts only where the recall states it", () => {
  const physics = findPack("physics-ohms-law")!;
  const biology = findPack("biology-respiration")!;
  const civics = findPack("civics-checks-balances")!;
  const audit = (pack: StudyPack, text: string) => auditRecall(pack, text, "keyboard", 50);
  const idea = (pack: StudyPack, text: string, id: string) =>
    audit(pack, text).concept_results.find((c) => c.concept_id === id)!;

  it("gives key terms from different sentences partial credit, unless a sentence points back", () => {
    const atp = idea(biology, "The energy comes from our food. ATP is a molecule in the cell.", "atp-energy");
    expect([atp.status, atp.matched_terms.length]).toEqual(["partial", 1]);
    expect(idea(biology, "The mitochondria release energy. It is stored as ATP.", "atp-energy").status).toBe(
      "mastered",
    );
    expect(idea(biology, "The cell takes in glucose. Oxygen is also taken in.", "inputs").status).toBe("mastered");
  });

  it("gives a recall that negates every idea nothing", () => {
    const report = audit(
      biology,
      "Glucose and oxygen do not go in. Mitochondria do not release energy. Energy is not stored as ATP. " +
        "Carbon dioxide and water are not waste. Glycolysis does not split glucose in the cytoplasm.",
    );
    expect([report.meaning_score, report.rigid_baseline.score]).toEqual([0, 0]);
    expect(report.concept_results.every((c) => c.conflict)).toBe(true);
  });

  it("takes back only the rest of a negated statement", () => {
    expect(idea(biology, "Mitochondria never release energy. The cell gets ATP somehow.", "atp-energy").status).not.toBe(
      "mastered",
    );
    const report = audit(physics, "Resistance does not block current completely, it just reduces it.");
    expect(report.concept_results.find((c) => c.concept_id === "resistance")!.status).toBe("mastered");
    expect(report.concept_results.some((c) => c.conflict)).toBe(false);
    expect(audit(civics, "The president, not Congress, carries out the laws.").concept_results.some((c) => c.conflict)).toBe(
      false,
    );
    // "Without" turns a negation back: the cell needs both.
    expect(idea(biology, "Cells cannot live without glucose and oxygen.", "inputs").matched_terms).toEqual([
      "glucose",
      "oxygen",
    ]);
  });

  it.each([
    "Checks and balances make sure the president is not too powerful.",
    "This stops won branch from becoming two powerful.",
    "Setiap cabang membatasi cabang lain supaya tidak ada yang terlalu berkuasa.",
    "Each branch can check the others so no branch gets to powerful.",
  ])("keeps the credit of an idea stated with a negation: %j", (text) => {
    expect(idea(civics, text, "purpose").status).toBe("mastered");
  });

  it("reads to as too only after a linking verb", () => {
    expect(idea(civics, "Checks and balances give more power to powerful people in charge.", "purpose").status).toBe(
      "blind_spot",
    );
  });

  it("calls a sentence against the practice rule a conflict, statement by statement", () => {
    expect(idea(biology, "Glycolysis happens in the mitochondria and makes oxygen.", "mitochondria").conflict).toBe(true);
    const executive = idea(civics, "Congress makes the laws and the president carries them out every day.", "executive");
    expect([executive.status, executive.conflict]).toEqual(["mastered", false]);
  });

  it("calls lowering both sides backwards, not a keyword list", () => {
    const report = audit(
      physics,
      "Current is a flow of charge. Voltage pushes the current along. Lowering the resistance lowers the current. " +
        "Voltage equals current times resistance.",
    );
    expect(report.concept_results.find((c) => c.concept_id === "inverse")!.conflict).toBe(true);
    expect(report.anti_gaming_flags).toEqual([]);
  });

  it("reads sound-alike spellings in a lesson from the learner's own notes", () => {
    const pack: StudyPack = {
      id: "own-photosynthesis",
      title: "Photosynthesis",
      subject: "Biology",
      reading_level: "Grade 8",
      source_text: "Chlorophyll in the leaves absorbs sunlight.",
      concepts: [
        {
          id: "chlorophyll",
          label: "Chlorophyll in the leaves absorbs sunlight",
          plain_definition: "Chlorophyll in the leaves absorbs sunlight.",
          weight: 1,
          key_terms: [{ term: "chlorophyll" }, { term: "leaves" }],
          micro_check: { prompt: "What absorbs sunlight?", plain_hint: "Chlorophyll in the leaves." },
        },
      ],
      causal_links: [],
      is_synthetic: true,
    };
    const report = auditRecall(pack, "The chlorofil in the leafs absorbs sunlite.", "keyboard", 50);
    expect(report.meaning_score).toBe(100);
    expect(new Set(report.rescued_tokens.map((t) => t.learner_token))).toEqual(new Set(["chlorofil", "leafs"]));
  });
});

describe("notes that share a subject inside a longer word", () => {
  it("does not read a restated note as a borrowed predicate", () => {
    // "The water runs off into rivers" restates "Rainwater runs off into rivers": same thing.
    const notes =
      "The water cycle moves water between the land, the oceans and the air. The sun heats water in oceans and lakes, and the water evaporates into water vapour. As the vapour rises, it cools and condenses into tiny droplets that form clouds. When the droplets join and get heavy, they fall as precipitation, such as rain or snow. Rainwater runs off into rivers or soaks into the ground, where it becomes groundwater. Plants also release water vapour through their leaves in a process called transpiration.";
    const { pack } = extractStudyPack("The water cycle", notes);
    const report = auditRecall(
      pack,
      "The sun heats ocean water so it evaporates into vapour. The vapour rises, cools and condenses into droplets that make clouds. Heavy droplets fall as precipitation like rain or snow. The water runs off into rivers or soaks into the ground as groundwater, and plants give off vapour through transpiration.",
      "keyboard",
      70,
    );
    expect(report.concept_results.some((c) => c.conflict)).toBe(false);
  });
});
