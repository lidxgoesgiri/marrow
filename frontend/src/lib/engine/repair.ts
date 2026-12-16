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
} from "@/lib/api/types";
import { collectRescues, halfUp, reversedFeedback } from "./audit";
import { contentTokens, cpLen, tokenize } from "./normalize";
import { answersRelation } from "./relations";
import {
  ARTICLES,
  answersQuestion,
  copiedFromLesson,
  grade,
  misstated,
  reversedIdeas,
  unsureSentences,
  weightedPercent,
} from "./semantic";

export const REVIEW_DAYS = [3, 7] as const;
// A shorter sentence cannot be told from the learner's own words.
const COPY_MIN_WORDS = 8;
const LISTED_FEEDBACK =
  "Those are key words of this idea. Now say it as a full sentence, " +
  "the way you would explain it to a friend.";

function status(concept: ConceptNode, covered: string[], unexplained = false): ConceptStatus {
  if (covered.length === concept.key_terms.length && !unexplained) return "mastered";
  return covered.length ? "partial" : "blind_spot";
}

// Words that say the learner met a term, not what it does: "I remember the mitochondria".
const FILLER = new Set("i we remember recall know think like saya aku ingat tahu".split(" "));
const UNSURE_FEEDBACK = "That is fine. Open the hint, read it once, then say the idea in your own words.";
const namedFeedback = (prompt: string) =>
  `You named a key term. Now answer the question in a sentence: ${prompt}`;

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
    let rescued: RescuedToken[] = [];
    let message: string;
    if (contentTokens(tokens).filter((w) => cpLen(w.norm) >= 2).length < 2) {
      message = "Write a few words about this idea, then check again.";
    } else if (copiedFromLesson(pack, tokens, COPY_MIN_WORDS)) {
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
        misstated(pack, said).has(concept.id);
      const answered = answersRelation(pack.id, found, said) ?? answersQuestion(concept, found, said);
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
        if (found.covered.some((t) => !asked.includes(t))) for (const t of asked) shown.add(t);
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
