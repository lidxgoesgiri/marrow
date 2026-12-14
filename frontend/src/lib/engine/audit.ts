// Mirror of backend/app/audit/service.py and calibration.py: the report and every sentence in it.

import type {
  AntiGamingFlag,
  CalibrationInsight,
  Channel,
  ConceptAuditItem,
  RescuedToken,
  SemanticAuditReport,
  StudyPack,
} from "@/lib/api/types";
import { cpLen, pyStrip, sentenceSpans, tokenize } from "./normalize";
import { type ConceptGrade, type Hit, grade, screen } from "./semantic";

export const RULES_VERSION = "marrow-v1.0";

const QUOTE_LIMIT = 160;
const MAX_RESCUES = 30;
const BAND_WIDTH = 12;

const FLAG_ADVICE: Record<AntiGamingFlag, string> = {
  too_short_to_verify:
    "Your recall is too short to check. Write at least one full sentence about what you remember.",
  copied_from_lesson:
    "Your recall matches the lesson text word for word. Close the notes and use your own words.",
  keyword_list_without_explanation:
    "You listed key words. Explain how they connect to earn full credit.",
};

const CALIBRATION_ADVICE: Record<CalibrationInsight["band"], string> = {
  overconfident: "You felt more sure than your recall showed. Start with the blind spots below.",
  underconfident: "You know more than you thought. Your recall covered the core ideas.",
  well_calibrated: "Your confidence matched your recall. Keep checking yourself this way.",
};

/** Python's half_up: floor(x + 0.5), like JavaScript's Math.round. */
export const halfUp = (value: number) => Math.floor(value + 0.5);

export function joinWords(items: string[]): string {
  if (items.length <= 2) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

const unique = (values: string[]) => [...new Set(values)];

/** The learner's own sentence, cut to 160 characters around the first hit. */
function quote(text: string, [start, end]: [number, number], hit: Hit): string {
  const raw = text.slice(start, end);
  const sentence = pyStrip(raw);
  const letters = Array.from(sentence);
  if (letters.length <= QUOTE_LIMIT) return sentence;
  const offset = start + raw.length - pyStrip(raw, false).length;
  const from = cpLen(text.slice(offset, hit.start));
  const low = Math.max(0, Math.min(from - QUOTE_LIMIT / 2, letters.length - QUOTE_LIMIT));
  const high = low + QUOTE_LIMIT;
  const middle = pyStrip(letters.slice(low, high).join(""));
  return `${low ? "…" : ""}${middle}${high < letters.length ? "…" : ""}`;
}

/**
 * One entry per learner word and key term, in reading order; exact matches are not rescues.
 * Capped, so a recall full of typos stays small.
 */
export function collectRescues(
  pairs: [Hit, ConceptGrade][],
  strict: Set<string>,
): RescuedToken[] {
  const seen = new Set<string>();
  const rescued: RescuedToken[] = [];
  for (const [hit, graded] of [...pairs].sort((a, b) => a[0].start - b[0].start)) {
    const key = `${hit.surface.toLowerCase()}\0${hit.keyTerm}`;
    if (hit.reason !== "exact" && !seen.has(key)) {
      seen.add(key);
      rescued.push({
        learner_token: hit.surface,
        matched_term: hit.form,
        key_term: hit.keyTerm,
        concept_id: graded.concept.id,
        rescue_reason: hit.reason,
        rigid_grader_penalized: !strict.has(`${graded.concept.id}\0${hit.keyTerm}`),
      });
      if (rescued.length === MAX_RESCUES) break;
    }
  }
  return rescued;
}

function feedback(graded: ConceptGrade, rescued: RescuedToken[]): string {
  if (graded.missing.length && !graded.covered.length) {
    return `Not in your recall yet. ${graded.concept.plain_definition}`;
  }
  if (graded.missing.length) {
    return (
      `You mentioned ${joinWords(graded.covered)}. ` +
      `Add ${joinWords(graded.missing)} to complete this idea.`
    );
  }
  if (rescued.length) {
    return `You explained this. Marrow read “${rescued[0].learner_token}” as “${rescued[0].matched_term}”.`;
  }
  return "You explained this clearly.";
}

function conceptItem(
  graded: ConceptGrade,
  strict: Set<string>,
  text: string,
  spans: [number, number][],
): ConceptAuditItem {
  const rescued = collectRescues(
    graded.hits.map((hit) => [hit, graded]),
    strict,
  );
  const first = graded.hits[0];
  const status = !graded.missing.length
    ? "mastered"
    : graded.covered.length
      ? "partial"
      : "blind_spot";
  return {
    concept_id: graded.concept.id,
    label: graded.concept.label,
    weight: graded.concept.weight,
    status,
    earned_ratio:
      halfUp((graded.covered.length / graded.concept.key_terms.length) * 100) / 100,
    matched_terms: [...graded.covered],
    missing_terms: [...graded.missing],
    evidence_quote: first ? quote(text, spans[first.sentence], first) : null,
    rescued_tokens: rescued,
    plain_feedback: feedback(graded, rescued),
  };
}

function verdict(penalized: string[]): string {
  if (!penalized.length) {
    return "No spelling penalties: every key term matched the answer key exactly.";
  }
  const words = penalized
    .slice(0, 5)
    .map((p) => `“${p}”`)
    .join(", ");
  const more = penalized.length > 5 ? ` and ${penalized.length - 5} more` : "";
  const noun = penalized.length === 1 ? "word" : "words";
  return `Marked ${penalized.length} misspelled or translated ${noun} as missing: ${words}${more}.`;
}

function tts(
  items: ConceptAuditItem[],
  meaning: number,
  rigid: number,
  flags: AntiGamingFlag[],
): string {
  const mastered = items.filter((item) => item.status === "mastered").length;
  const lines = [
    `Marrow found ${mastered} of ${items.length} key ideas fully explained, ` +
      `for a meaning score of ${meaning} percent.`,
    `A strict spelling grader would give ${rigid} percent.`,
  ];
  const gaps = items.filter((item) => item.status !== "mastered").map((item) => item.label);
  if (flags.length) lines.push(FLAG_ADVICE[flags[0]]);
  else if (gaps.length) lines.push(`Next, practice this idea: ${gaps[0]}.`);
  return lines.join(" ");
}

function calibrate(jolConfidence: number, meaningScore: number): CalibrationInsight {
  const gap = jolConfidence - meaningScore;
  const band = gap > BAND_WIDTH ? "overconfident" : gap < -BAND_WIDTH ? "underconfident" : "well_calibrated";
  return {
    jol_confidence: jolConfidence,
    meaning_score: meaningScore,
    gap,
    band,
    plain_advice: CALIBRATION_ADVICE[band],
  };
}

function auditId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function auditRecall(
  pack: StudyPack,
  recallText: string,
  channel: Channel,
  jolConfidence: number,
): SemanticAuditReport {
  const tokens = tokenize(recallText);
  const rigid = grade(pack, recallText, tokens, "rigid");
  const marrow = grade(pack, recallText, tokens, "marrow");
  const { flags, cap } = screen(pack, recallText, tokens);
  const rigidScore = Math.min(halfUp(rigid.score), cap);
  const meaning = Math.min(halfUp(marrow.score), cap);

  const strict = new Set(
    rigid.concepts.flatMap((g) => g.covered.map((term) => `${g.concept.id}\0${term}`)),
  );
  const spans = sentenceSpans(recallText);
  const items = marrow.concepts.map((g) => conceptItem(g, strict, recallText, spans));

  const rescued = collectRescues(
    marrow.concepts.flatMap((g) => g.hits.map((hit): [Hit, ConceptGrade] => [hit, g])),
    strict,
  );
  const penalized = unique(rescued.filter((r) => r.rigid_grader_penalized).map((r) => r.learner_token));

  return {
    audit_id: auditId(),
    study_pack_id: pack.id,
    study_pack_title: pack.title,
    channel,
    rigid_baseline: {
      score: rigidScore,
      matched_exact_terms: unique(rigid.concepts.flatMap((g) => g.covered)),
      penalized_tokens: penalized,
      verdict_summary: verdict(penalized),
    },
    meaning_score: meaning,
    fairness_recovery_delta: meaning - rigidScore,
    rescued_tokens: rescued,
    concept_results: items,
    blind_spot_ids: items.filter((i) => i.status === "blind_spot").map((i) => i.concept_id),
    // A copied or keyword-only answer explains nothing, so no link is claimed.
    causal_links_matched: flags.length ? [] : [...marrow.links],
    calibration: calibrate(jolConfidence, meaning),
    anti_gaming_flags: flags,
    tts_summary: tts(items, meaning, rigidScore, flags),
    rules_version: RULES_VERSION,
  };
}
