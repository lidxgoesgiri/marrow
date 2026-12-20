// Mirror of backend/app/audit/service.py and calibration.py: the report and every sentence in it.

import type {
  AntiGamingFlag,
  CalibrationInsight,
  Channel,
  ConceptAuditItem,
  ConceptNode,
  RescuedToken,
  SemanticAuditReport,
  StudyPack,
} from "@/lib/api/types";
import { type Token, contentTokens, cpLen, pyStrip, sentenceSpans, tokenize } from "./normalize";
import { relationVerdict } from "./relations";
import {
  type ConceptGrade,
  DOWN,
  type Hit,
  UP,
  grade,
  inOneSentence,
  misstated,
  reversedIdeas,
  screen,
  statements,
  unsureWords,
  without,
} from "./semantic";

export const RULES_VERSION = "marrow-v1.17";

const QUOTE_LIMIT = 160;
const MAX_RESCUES = 30;
const BAND_WIDTH = 12;

const FLAG_ADVICE: Record<AntiGamingFlag, string> = {
  too_short_to_verify:
    "Your recall is too short to check. Write a few more words about what you remember.",
  copied_from_lesson:
    "Your recall repeats the lesson text almost word for word. Close the notes and use your own words.",
  close_to_lesson_wording:
    "Much of your recall follows the lesson's own wording, so it is capped at 50%. Say the ideas in your own words to show what you understand.",
  keyword_list_without_explanation:
    "You listed key words. Explain how they connect to earn full credit.",
};

const CALIBRATION_ADVICE: Record<CalibrationInsight["band"], string> = {
  overconfident: "You felt more sure than your recall showed. Start with the blind spots below.",
  underconfident: "Your recall covered more key ideas than you expected.",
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

type Note = "copied" | "reversed" | "listed" | null;

export const COPIED_FEEDBACK =
  "This matches the lesson word for word, so it does not count yet. Explain it in your own words.";

export const REVERSED_LEAD = "Check this idea: your answer goes against the lesson.";
export const reversedFeedback = (definition: string) => `${REVERSED_LEAD} ${definition}`;

/** First hit of the sentence that holds the most of this idea's key terms. */
function evidence(hits: Hit[]): Hit | undefined {
  const terms = new Map<number, Set<string>>();
  for (const hit of hits) {
    terms.set(hit.sentence, (terms.get(hit.sentence) ?? new Set<string>()).add(hit.keyTerm));
  }
  let best: number | undefined;
  for (const [sentence, found] of terms) {
    const size = best === undefined ? -1 : terms.get(best)!.size;
    if (found.size > size || (found.size === size && sentence < best!)) best = sentence;
  }
  return hits.find((hit) => hit.sentence === best);
}

function feedback(graded: ConceptGrade, rescued: RescuedToken[], note: Note): string {
  if (note === "copied") return COPIED_FEEDBACK;
  if (note === "reversed") return reversedFeedback(graded.concept.plain_definition);
  if (note === "listed" && !graded.missing.length) {
    return (
      "You named the key terms of this idea. Now explain it in a sentence: " +
      graded.concept.micro_check.prompt
    );
  }
  if (graded.missing.length && !graded.covered.length) {
    return `Not in your recall yet. ${graded.concept.plain_definition}`;
  }
  if (graded.missing.length) {
    // A question, not a list of words to add: naming the missing term invites stuffing it in.
    return (
      `You mentioned ${joinWords(graded.covered)}. Part of this idea is still missing. ` +
      `Ask yourself: ${graded.concept.micro_check.prompt}`
    );
  }
  if (rescued.length) {
    return `You used the key terms of this idea. Marrow read “${rescued[0].learner_token}” as “${rescued[0].matched_term}”.`;
  }
  return "You used the key terms of this idea.";
}

function conceptItem(
  graded: ConceptGrade,
  strict: Set<string>,
  text: string,
  spans: [number, number][],
  note: Note,
): ConceptAuditItem {
  const rescued = collectRescues(
    graded.hits.map((hit) => [hit, graded]),
    strict,
  );
  const first = evidence(graded.hits);
  // A list or a few loose words shows the terms, not the idea: it stays open for practice.
  const status =
    !graded.missing.length && note !== "listed"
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
    plain_feedback: feedback(graded, rescued, note),
    conflict: note === "reversed",
  };
}

const COPIED_VERDICT = "Not compared word by word: this recall matches the lesson text.";

function verdict(penalized: string[], matched: boolean): string {
  if (!penalized.length && !matched) {
    return "No key terms from the answer key were found in this recall.";
  }
  if (!penalized.length) {
    return "No spelling penalties: the key terms you wrote match the answer key exactly.";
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
  pack: StudyPack,
  items: ConceptAuditItem[],
  meaning: number,
  rigid: number,
  flags: AntiGamingFlag[],
): string {
  const mastered = items.filter((item) => item.status === "mastered").length;
  const lines = [
    `Marrow found the key terms of ${mastered} of ${items.length} ideas, ` +
      `for a score of ${meaning} percent.`,
    `A strict spelling grader would give ${rigid} percent.`,
  ];
  // The question, never the label: the label of an open idea is its answer.
  const gaps = items
    .filter((item) => item.status !== "mastered")
    .flatMap((item) => pack.concepts.filter((c) => c.id === item.concept_id).map((c) => c.micro_check.prompt));
  if (flags.length) lines.push(FLAG_ADVICE[flags[0]]);
  else if (gaps.length) lines.push(`Next, answer this question: ${gaps[0]}`);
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

const readsADirection = (concept: ConceptNode) =>
  concept.key_terms.some((kt) => {
    const stems = contentTokens(tokenize(kt.term)).map((t) => t.stem);
    return stems.length === 1 && (UP.has(stems[0]) || DOWN.has(stems[0]));
  });

/**
 * Ideas a sentence states against the rule their practice question is checked with:
 * "Glycolysis happens in the mitochondria" is not where the energy is released.
 *
 * Read in the fewest statements of a sentence that hold every key term of the idea: in
 * "Congress makes laws and the courts interpret them" the courts make nothing. The rule judges
 * those words next to the lesson's own statement of the idea, so only a contradiction can fail
 * it. Ideas the recall reads another way are left to that reading: a direction ("less current")
 * to reversedIdeas, counted products to misstated, since their rules assume the question's own
 * setting.
 */
function againstRules(pack: StudyPack, text: string, said: Token[], graded: ConceptGrade[]): Set<string> {
  const sentences = new Map<number, Token[]>();
  for (const token of said) {
    const list = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, list);
    list.push(token);
  }
  const part = new Map<number, number>();
  for (const words of sentences.values()) {
    const ids = statements(words);
    words.forEach((t, i) => part.set(t.start, ids[i]));
  }
  const found = new Set<string>();
  for (const g of graded) {
    const concept = g.concept;
    if ((concept.counts ?? []).length || readsADirection(concept)) continue;
    const terms = new Map<string, [number, number, Set<string>]>();
    for (const hit of g.hits) {
      const at = part.get(hit.start)!;
      const key = `${hit.sentence}:${at}`;
      if (!terms.has(key)) terms.set(key, [hit.sentence, at, new Set<string>()]);
      terms.get(key)![2].add(hit.keyTerm);
    }
    for (const [sentence, first] of terms.values()) {
      const held = new Set<string>();
      for (const [inSentence, last, named] of terms.values()) {
        if (inSentence !== sentence || last < first) continue;
        for (const term of named) held.add(term);
        if (held.size === concept.key_terms.length) {
          const window = sentences.get(sentence)!.filter((t) => {
            const at = part.get(t.start)!;
            return first <= at && at <= last;
          });
          if (relationVerdict(pack.id, concept.id, graded, window, text) === "against") {
            found.add(concept.id);
          }
          break;
        }
      }
    }
  }
  return found;
}

export function auditRecall(
  pack: StudyPack,
  recallText: string,
  channel: Channel,
  jolConfidence: number,
): SemanticAuditReport {
  const tokens = tokenize(recallText);
  // "I do not know what glycolysis means" names a term and states nothing.
  const unsure = unsureWords(tokens, recallText);
  const said = tokens.filter((t) => !unsure.has(t.start));
  let marrow = grade(pack, recallText, said, "marrow");
  // A backwards idea earns nothing from either grader, so the comparison stays fair.
  // Before backwards ideas are blanked, so their key terms still count as written.
  const hits = marrow.concepts.flatMap((g) => g.hits.map((h): [number, number] => [h.start, h.end]));
  const { flags, cap } = screen(pack, recallText, tokens, hits);
  const backwards = reversedIdeas(marrow.concepts, said);
  for (const id of misstated(pack, recallText, said, marrow.concepts)) backwards.add(id);
  for (const id of againstRules(pack, recallText, said, marrow.concepts)) backwards.add(id);
  for (const g of marrow.concepts) if (g.denied) backwards.add(g.concept.id);
  let rigid = without(inOneSentence(grade(pack, recallText, said, "rigid"), said), backwards);
  marrow = without(inOneSentence(marrow, said), backwards);
  const copied = flags.includes("copied_from_lesson");
  if (copied) {
    // Pasted text proves nothing: no idea counts as recalled, so each one is reviewed again.
    const everything = new Set(pack.concepts.map((c) => c.id));
    rigid = without(rigid, everything);
    marrow = without(marrow, everything);
  }
  const rigidScore = Math.min(halfUp(rigid.score), cap);
  const meaning = Math.min(halfUp(marrow.score), cap);

  const strict = new Set(
    rigid.concepts.flatMap((g) => g.covered.map((term) => `${g.concept.id}\0${term}`)),
  );
  const spans = sentenceSpans(recallText);
  const items = marrow.concepts.map((g) =>
    conceptItem(
      g,
      strict,
      recallText,
      spans,
      copied ? "copied" : backwards.has(g.concept.id) ? "reversed" : flags.length ? "listed" : null,
    ),
  );

  const rescued = collectRescues(
    marrow.concepts.flatMap((g) => g.hits.map((hit): [Hit, ConceptGrade] => [hit, g])),
    strict,
  );
  const penalized = unique(rescued.filter((r) => r.rigid_grader_penalized).map((r) => r.learner_token));

  const matched = unique(rigid.concepts.flatMap((g) => g.covered));

  return {
    audit_id: auditId(),
    study_pack_id: pack.id,
    study_pack_title: pack.title,
    channel,
    rigid_baseline: {
      score: rigidScore,
      matched_exact_terms: matched,
      penalized_tokens: penalized,
      verdict_summary: copied ? COPIED_VERDICT : verdict(penalized, matched.length > 0),
    },
    meaning_score: meaning,
    fairness_recovery_delta: meaning - rigidScore,
    rescued_tokens: rescued,
    concept_results: items,
    blind_spot_ids: items.filter((i) => i.status === "blind_spot").map((i) => i.concept_id),
    // A copied, keyword-only or backwards answer explains nothing, so no link is claimed.
    causal_links_matched: flags.length || backwards.size ? [] : [...marrow.links],
    calibration: calibrate(jolConfidence, meaning),
    anti_gaming_flags: flags,
    tts_summary: tts(pack, items, meaning, rigidScore, flags),
    rules_version: RULES_VERSION,
  };
}
