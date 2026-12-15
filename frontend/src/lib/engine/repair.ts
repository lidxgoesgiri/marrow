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
import { copiedFromLesson, grade, reversedIdeas, weightedPercent } from "./semantic";

export const REVIEW_DAYS = [3, 7] as const;
const COPY_MIN_WORDS = 6;

function status(concept: ConceptNode, covered: string[]): ConceptStatus {
  if (covered.length === concept.key_terms.length) return "mastered";
  return covered.length ? "partial" : "blind_spot";
}

function feedback(concept: ConceptNode, covered: string[], rescued: RescuedToken[]): string {
  const missing = concept.key_terms.map((kt) => kt.term).filter((t) => !covered.includes(t));
  if (!missing.length) {
    const fixed = "Fixed. You now cover every part of this idea.";
    if (rescued.length) {
      return `${fixed} Marrow read “${rescued[0].learner_token}” as “${rescued[0].matched_term}”.`;
    }
    return fixed;
  }
  if (covered.length) {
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
  const outcomes: RepairOutcome[] = [];
  for (const answer of answers) {
    const concept = pack.concepts.find((c) => c.id === answer.concept_id);
    if (!concept) throw new Error(`This lesson has no idea called '${answer.concept_id}'.`);
    const before = status(concept, covered.get(concept.id)!);
    const tokens = tokenize(answer.answer_text);
    let rescued: RescuedToken[] = [];
    let message: string;
    if (contentTokens(tokens).filter((w) => cpLen(w.norm) >= 2).length < 2) {
      message = "Write a few words about this idea, then check again.";
    } else if (copiedFromLesson(pack, tokens, COPY_MIN_WORDS)) {
      message = "That matches the hint word for word. Try saying it in your own words.";
    } else {
      const graded = grade(pack, answer.answer_text, tokens, "marrow").concepts;
      const found = graded.find((g) => g.concept.id === concept.id)!;
      const strict = grade(pack, answer.answer_text, tokens, "rigid").concepts.find(
        (g) => g.concept.id === concept.id,
      )!;
      if (reversedIdeas(graded, tokens).has(concept.id)) {
        message = reversedFeedback(concept.plain_definition);
      } else {
        const had = covered.get(concept.id)!;
        covered.set(
          concept.id,
          concept.key_terms
            .map((kt) => kt.term)
            .filter((t) => had.includes(t) || found.covered.includes(t)),
        );
        rescued = collectRescues(
          found.hits.map((hit) => [hit, found]),
          new Set(strict.covered.map((t) => `${concept.id}\0${t}`)),
        );
        message = feedback(concept, covered.get(concept.id)!, rescued);
      }
    }
    const now = covered.get(concept.id)!;
    outcomes.push({
      concept_id: concept.id,
      label: concept.label,
      repaired: status(concept, now) === "mastered" && before !== "mastered",
      status_before: before,
      status_after: status(concept, now),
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
          status(c, original.get(c.id)!) !== "mastered" &&
          status(c, covered.get(c.id)!) === "mastered",
      )
      .map((c) => c.id),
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
