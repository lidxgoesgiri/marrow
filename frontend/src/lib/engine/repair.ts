// Mirror of backend/app/repair/service.py: immediate blind-spot micro-repair, graded with the
// same forgiving matcher, and the day-3/day-7 spaced review list.

import type {
  ConceptNode,
  ConceptStatus,
  RepairAnswer,
  RepairOutcome,
  RepairState,
  RescuedToken,
  SealedAudit,
  SpacedReviewItem,
  StudyPack,
} from "@/lib/api/types";
import { collectRescues, halfUp, reversedFeedback } from "./audit";
import { type Token, classify, contentTokens, cpLen, sentenceSpans, tokenize, translate } from "./normalize";
import { BLANK } from "./extract";
import { answersRelation } from "./relations";
import {
  ARTICLES,
  type ConceptGrade,
  answersQuestion,
  copiedFromLesson,
  grade,
  lessonPieces,
  misstated,
  reversedIdeas,
  unsureSentences,
  weightedPercent,
} from "./semantic";

export const REVIEW_DAYS = [3, 7] as const;
// A shorter sentence cannot be told from the learner's own words.
const COPY_MIN_WORDS = 8;
// A hint sentence this long, copied whole, is not the learner's own words either.
const HINT_COPY_WORDS = 5;
const LISTED_FEEDBACK =
  "Those are key words of this idea. Now say it as a full sentence, " +
  "the way you would explain it to a friend.";

function status(concept: ConceptNode, covered: string[], unexplained = false): ConceptStatus {
  if (covered.length === concept.key_terms.length && !unexplained) return "mastered";
  return covered.length ? "partial" : "blind_spot";
}

// Words that say the learner met a term, not what it does: "I remember the mitochondria".
const FILLER = new Set("i we remember recall know think like saya aku ingat tahu".split(" "));
// Words that point back at what the question is about: "It pushes the current".
const REFERS = new Set("it its they them their this these those ini itu dia mereka ella ellos esto eso".split(" "));
const UNSURE_FEEDBACK = "That is fine. Open the hint, read it once, then say the idea in your own words.";
const namedFeedback = (prompt: string) =>
  `You named a key term. Now answer the question in a sentence: ${prompt}`;

/**
 * The answer holds a whole sentence of the hint. A sentence that is also a key-idea label does
 * not count: the app shows the labels to be remembered.
 */
function copiesHint(pack: StudyPack, concept: ConceptNode, tokens: Token[]): boolean {
  const said = ` ${tokens.map((t) => t.norm).join(" ")} `;
  const labels = new Set(pack.concepts.map((c) => tokenize(c.label).map((t) => t.norm).join(" ")));
  const hint = concept.micro_check.plain_hint;
  return sentenceSpans(hint).some(([start, end]) => {
    const norms = tokenize(hint.slice(start, end)).map((t) => t.norm);
    const line = norms.join(" ");
    return norms.length >= HINT_COPY_WORDS && !labels.has(line) && said.includes(` ${line} `);
  });
}

/**
 * The answer points back at what the question names ("It pushes the current") or keeps to the
 * lesson's words. "My dog runs in the park" does not say what the executive branch does.
 */
function aboutTheQuestion(
  pack: StudyPack,
  concept: ConceptNode,
  asked: string[],
  said: Token[],
  graded: ConceptGrade[],
): boolean {
  const named = new Set(
    concept.key_terms
      .filter((kt) => asked.includes(kt.term))
      .flatMap((kt) => [kt.term, ...(kt.aliases ?? [])])
      .flatMap((phrase) => contentTokens(tokenize(phrase)).map((t) => t.stem)),
  );
  if (said.some((t) => REFERS.has(t.norm) || named.has(t.stem))) return true;
  const known = new Set(lessonPieces(pack).flatMap((piece) => tokenize(piece).map((t) => t.stem)));
  const spans = graded.flatMap((g) => g.hits.map((h) => [h.start, h.end]));
  return contentTokens(said).every(
    (t) =>
      ARTICLES.has(t.norm) ||
      FILLER.has(t.norm) ||
      known.has(t.stem) ||
      translate(t.norm) !== null ||
      spans.some(([start, end]) => start <= t.start && t.start < end) ||
      [...known].some((word) => classify(t.stem, word) !== null),
  );
}

/** Words for a decision already made: A match only when the idea is closed. */
function feedback(concept: ConceptNode, after: ConceptStatus, found: boolean, rescued: RescuedToken[]): string {
  if (after === "mastered") {
    const fixed = "Your answer matches the lesson check.";
    if (rescued.length) {
      return `${fixed} Marrow read “${rescued[0].learner_token}” as “${rescued[0].matched_term}”.`;
    }
    return fixed;
  }
  if (found && after === "partial") {
    return `Closer. Part of this idea is still missing. Hint: ${concept.micro_check.plain_hint}`;
  }
  return `Not yet. Hint: ${concept.micro_check.plain_hint}`;
}

/** Throws Error("This lesson has no idea called '<id>'.") for a concept the lesson lacks. */
export function applyRepairs(
  sealed: SealedAudit,
  answers: RepairAnswer[],
): { sealed: SealedAudit; outcomes: RepairOutcome[] } {
  const { pack, report } = sealed;
  const original = new Map(report.concept_results.map((i) => [i.concept_id, [...i.matched_terms]]));
  const previous = sealed.repair.covered;
  const covered = new Map(
    [...original].map(([cid, terms]) => [
      cid,
      [...terms, ...(Object.hasOwn(previous, cid) ? previous[cid] : [])],
    ]),
  );
  // Ideas whose terms were all there at first, but only as a list or in too few words.
  const listed = new Set(
    report.concept_results
      .filter((item) => item.status !== "mastered" && !item.missing_terms.length)
      .map((item) => item.concept_id),
  );
  const unexplained = new Set([...listed].filter((id) => !(sealed.repair.explained ?? []).includes(id)));
  const outcomes: RepairOutcome[] = [];
  for (const answer of answers) {
    const concept = pack.concepts.find((c) => c.id === answer.concept_id);
    if (!concept) throw new Error(`This lesson has no idea called '${answer.concept_id}'.`);
    const before = status(concept, covered.get(concept.id)!, unexplained.has(concept.id));
    const tokens = tokenize(answer.answer_text);
    // A fill-in answer repeats the words around the blanks; only what fills them can be a copy.
    let own = tokens;
    if (concept.micro_check.prompt.includes(BLANK)) {
      const shown = new Set(tokenize(concept.micro_check.prompt).map((t) => t.norm));
      own = tokens.filter((t) => !shown.has(t.norm));
    }
    let rescued: RescuedToken[] = [];
    let message: string;
    if (contentTokens(tokens).filter((w) => cpLen(w.norm) >= 2).length < 2) {
      message = "Write a few words about this idea, then check again.";
    } else if (copiedFromLesson(pack, own, COPY_MIN_WORDS) || copiesHint(pack, concept, own)) {
      message = "That matches the hint word for word. Try saying it in your own words.";
    } else {
      // "I do not know what glycolysis means" names a term and states nothing.
      const unsure = unsureSentences(tokens);
      const said = tokens.filter((t) => !unsure.has(t.sentence));
      const graded = grade(pack, answer.answer_text, said, "marrow").concepts;
      const found = graded.find((g) => g.concept.id === concept.id)!;
      const strict = grade(pack, answer.answer_text, said, "rigid").concepts.find(
        (g) => g.concept.id === concept.id,
      )!;
      const single = new Set(
        graded.flatMap((g) => g.hits.filter((h) => !h.surface.trim().includes(" ")).map((h) => h.start)),
      );
      const conflict =
        found.denied ||
        reversedIdeas(graded, said).has(concept.id) ||
        misstated(pack, answer.answer_text, said, graded).has(concept.id);
      const answered =
        answersRelation(pack.id, concept.id, graded, said, answer.answer_text) ?? answersQuestion(concept, found, said);
      if (conflict) {
        message = reversedFeedback(concept.plain_definition);
      } else if (unsure.size && !found.hits.length && !answered) {
        message = UNSURE_FEEDBACK;
      } else if (
        !answered &&
        said.every((t) => single.has(t.start) || ARTICLES.has(t.norm) || FILLER.has(t.norm))
      ) {
        message = LISTED_FEEDBACK;
      } else if (answered === false) {
        // The question asks what happens; a key term alone does not say it.
        message = found.hits.length
          ? namedFeedback(concept.micro_check.prompt)
          : feedback(concept, before, false, []);
      } else if (answered) {
        unexplained.delete(concept.id);
        covered.set(
          concept.id,
          concept.key_terms.map((kt) => kt.term),
        );
        rescued = collectRescues(
          found.hits.map((hit) => [hit, found]),
          new Set(strict.covered.map((t) => `${concept.id}\0${t}`)),
        );
        message = feedback(concept, "mastered", true, rescued);
      } else {
        // The question already names some terms ("...in the cytoplasm?"): an answer
        // that adds something of its own does not have to repeat them.
        const prompt = concept.micro_check.prompt;
        const asked = grade(pack, prompt, tokenize(prompt), "marrow").concepts.find(
          (g) => g.concept.id === concept.id,
        )!.covered;
        const shown = new Set(found.covered);
        if (found.covered.some((t) => !asked.includes(t)) && aboutTheQuestion(pack, concept, asked, said, graded)) {
          for (const t of asked) shown.add(t);
        }
        if (found.covered.length) unexplained.delete(concept.id);
        const had = covered.get(concept.id)!;
        covered.set(
          concept.id,
          concept.key_terms.map((kt) => kt.term).filter((t) => had.includes(t) || shown.has(t)),
        );
        rescued = collectRescues(
          found.hits.map((hit) => [hit, found]),
          new Set(strict.covered.map((t) => `${concept.id}\0${t}`)),
        );
        message = feedback(
          concept,
          status(concept, covered.get(concept.id)!, unexplained.has(concept.id)),
          found.covered.length > 0,
          rescued,
        );
      }
    }
    const now = covered.get(concept.id)!;
    outcomes.push({
      concept_id: concept.id,
      label: concept.label,
      repaired: status(concept, now, unexplained.has(concept.id)) === "mastered" && before !== "mastered",
      status_before: before,
      status_after: status(concept, now, unexplained.has(concept.id)),
      matched_terms: [...now],
      missing_terms: concept.key_terms.map((kt) => kt.term).filter((t) => !now.includes(t)),
      rescued_tokens: rescued,
      feedback: message,
    });
  }

  // Round each total once, so a repaired score equals a fresh audit with the same terms.
  const total = (terms: Map<string, string[]>) =>
    halfUp(
      weightedPercent(
        pack.concepts.map((c) => [c.weight, terms.get(c.id)!.length, c.key_terms.length]),
      ),
    );
  const updated = Math.min(100, report.meaning_score + total(covered) - total(original));
  const repair: RepairState = {
    covered: Object.fromEntries(
      [...covered].map(([cid, terms]) => [cid, terms.filter((t) => !original.get(cid)!.includes(t))]),
    ),
    updated_score: updated,
    score_gain: updated - report.meaning_score,
    repaired_ids: pack.concepts
      .filter(
        (c) =>
          status(c, original.get(c.id)!, listed.has(c.id)) !== "mastered" &&
          status(c, covered.get(c.id)!, unexplained.has(c.id)) === "mastered",
      )
      .map((c) => c.id),
    explained: [...listed].filter((id) => !unexplained.has(id)).sort(),
  };
  return { sealed: { ...sealed, repair }, outcomes };
}

/** Revisit every idea that was not mastered at first recall, repaired or not, at day 3 and 7. */
export function spacedReviews(sealed: SealedAudit, today: string): SpacedReviewItem[] {
  const weak = sealed.report.concept_results.filter((item) => item.status !== "mastered");
  return REVIEW_DAYS.flatMap((days) =>
    weak.map((item) => {
      const concept = sealed.pack.concepts.find((c) => c.id === item.concept_id);
      return {
        concept_id: item.concept_id,
        label: item.label,
        prompt: concept ? concept.micro_check.prompt : item.label,
        interval_days: days,
        due_date: isoDay(today, days),
      };
    }),
  );
}

/** "YYYY-MM-DD" plus a number of days, as Python's date + timedelta. Throws on a malformed day. */
export function isoDay(day: string, plus = 0): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const date = parts ? new Date(Date.UTC(+parts[1], +parts[2] - 1, +parts[3])) : null;
  if (!parts || !date || date.toISOString().slice(0, 10) !== day) {
    throw new Error(`"${day}" is not a calendar day in YYYY-MM-DD form.`);
  }
  date.setUTCDate(date.getUTCDate() + plus);
  return date.toISOString().slice(0, 10);
}
