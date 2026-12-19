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
import { COPIED_FEEDBACK, collectRescues, halfUp, reversedFeedback } from "./audit";
import { type Token, classify, contentTokens, cpLen, sentenceSpans, tokenize, translate } from "./normalize";
import { BLANK, fillInBlanks } from "./extract";
import {
  BUT,
  NO,
  type Verdict,
  namesAnswer,
  relationVerdict,
  shortAnswer,
  shortSentence,
} from "./relations";
import {
  ARTICLES,
  COPY_RATIO,
  type ConceptGrade,
  answersQuestion,
  grade,
  lessonPieces,
  misstated,
  reversedIdeas,
  unsureWords,
  weightedPercent,
} from "./semantic";

export const REVIEW_DAYS = [3, 7] as const;
// Fewer words than this, beyond the ones the question shows, cannot be told from the learner's
// own words: "If the resistance goes up, the current goes down" repeats the question and adds
// one word. The same holds for a hint sentence copied whole: "The current goes down." is how
// anyone would answer, while a pasted hint of eight new words is not.
const COPY_MIN_WORDS = 8;
// How many words an answer may use to fill one blank of a fill-in question: "the leaves".
const FILL_WORDS = 3;
const HINT_COPY_FEEDBACK = "That matches the hint word for word. Try saying it in your own words.";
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
// A whole sentence the rules could not read: asking for "a sentence" again would be wrong.
const unmatchedFeedback = (prompt: string) =>
  `Marrow could not match this to the lesson check. Compare it with the hint, then try other words: ${prompt}`;
// From this many words an answer counts as a sentence, not a named term.
const SENTENCE_WORDS = 4;

/**
 * Where a pasted answer comes from, "hint" or "lesson"; null for the learner's own words.
 *
 * A paste says COPY_MIN_WORDS words or more beyond the question, nearly all of them inside whole
 * sentences of the hint or the lesson. "It is split into two smaller molecules called pyruvate"
 * repeats lesson words but holds no whole sentence. A key-idea label does not count: the app
 * shows the labels to be remembered.
 */
function copied(pack: StudyPack, concept: ConceptNode, tokens: Token[], shown: Set<string>): "hint" | "lesson" | null {
  const norms = tokens.map((t) => t.norm);
  const own = norms.flatMap((norm, i) => (shown.has(norm) ? [] : [i]));
  if (own.length < COPY_MIN_WORDS) return null;
  const labels = new Set(pack.concepts.map((c) => tokenize(c.label).map((t) => t.norm).join(" ")));
  const inside = new Set<number>();
  let source: "hint" | "lesson" = "lesson";
  for (const piece of lessonPieces(pack)) {
    for (const [start, end] of sentenceSpans(piece)) {
      const line = tokenize(piece.slice(start, end)).map((t) => t.norm);
      if (!line.length || labels.has(line.join(" "))) continue;
      for (let i = 0; i + line.length <= norms.length; i++) {
        if (line.every((norm, k) => norms[i + k] === norm)) {
          for (let k = i; k < i + line.length; k++) inside.add(k);
          if (piece === concept.micro_check.plain_hint) source = "hint";
        }
      }
    }
  }
  return own.filter((i) => inside.has(i)).length >= COPY_RATIO * own.length ? source : null;
}

/** What an answer that repeats the words around a blank puts in that blank. */
function fillers(before: string | null, after: string | null, said: Token[]): Token[][] {
  const sentences = new Map<number, Token[]>();
  for (const token of said) {
    const list = sentences.get(token.sentence);
    if (list) list.push(token);
    else sentences.set(token.sentence, [token]);
  }
  const found: Token[][] = [];
  for (const list of sentences.values()) {
    for (const [i, token] of list.entries()) {
      if (before === null) {
        if (token.norm === after) found.push(list.slice(Math.max(0, i - FILL_WORDS), i));
      } else if (token.norm === before) {
        const rest = list.slice(i + 1, i + 2 + FILL_WORDS);
        const end = rest.findIndex((t) => t.norm === after);
        if (end >= 0) found.push(rest.slice(0, end));
        else if (after === null) found.push(rest.slice(0, FILL_WORDS));
      }
    }
  }
  return found.filter((filler) => filler.length);
}

/**
 * A fill-in answer earns the idea when it holds every blank's own key term, however spelled, and
 * no blank it writes out holds a term that belongs elsewhere: "Clouds condense to form water
 * vapour" swaps two. "against": it denies the notes ("Oxygen is not released").
 */
function fillsBlanks(concept: ConceptNode, found: ConceptGrade, graded: ConceptGrade[], said: Token[]): Verdict {
  if (!tokenize(concept.plain_definition).some((t) => NO.has(t.norm))) {
    const at = new Map(said.map((t, i) => [t.start, i]));
    for (const hit of found.hits) {
      const i = at.get(hit.start)!;
      for (const [j, token] of said.entries()) {
        const [lo, hi] = i < j ? [i, j] : [j, i];
        if (
          NO.has(token.norm) &&
          token.clause === said[i].clause &&
          !said.slice(lo, hi).some((t) => BUT.has(t.norm))
        ) {
          return "against";
        }
      }
    }
  }
  // Every key term, of this idea or another, read at each word of the answer.
  const terms = new Map<number, Set<string>>();
  for (const g of graded) {
    for (const hit of g.hits) {
      for (const token of said) {
        if (hit.start <= token.start && token.start < hit.end) {
          const at = terms.get(token.start) ?? new Set<string>();
          at.add(`${g.concept.id}\0${hit.keyTerm}`);
          terms.set(token.start, at);
        }
      }
    }
  }
  const blanks = fillInBlanks(concept);
  for (const [before, after, own] of blanks) {
    const held = fillers(before, after, said)
      .map((filler) => new Set(filler.flatMap((t) => [...(terms.get(t.start) ?? [])])))
      .filter((h) => h.size);
    if (held.length && !held.some((h) => own.some((term) => h.has(`${concept.id}\0${term}`)))) return "absent";
  }
  // Key terms and nothing else fill the blanks in order: "glucose and water" swaps
  // "...and [water] into [glucose]".
  if (said.every((t) => t.stop || terms.has(t.start))) {
    const distinct = [...new Map(blanks.map(([, , own]) => [own.join("\0"), own])).values()];
    const named = distinct
      .map((own) => Math.min(...found.hits.filter((h) => own.includes(h.keyTerm)).map((h) => h.start)))
      .filter((first) => Number.isFinite(first));
    if (named.some((first, i) => i > 0 && first < named[i - 1])) return "absent";
  }
  return found.covered.length === concept.key_terms.length ? "said" : "absent";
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
    // One word can fill a blank: "transpiration".
    const fillIn = concept.micro_check.prompt.includes(BLANK);
    // An answer may repeat its question ("If the resistance goes up, ..."), and a fill-in answer
    // the words around its blanks: only what the answer adds can be a copy.
    const shown = new Set(tokenize(concept.micro_check.prompt).map((t) => t.norm));
    let rescued: RescuedToken[] = [];
    let message: string;
    // A formula counts each letter: "I = V / R".
    const words = answer.answer_text.includes("=") ? tokens : tokens.filter((w) => cpLen(w.norm) >= 2);
    const source = copied(pack, concept, tokens, shown);
    // One word fills a blank or answers "Which branch makes the laws?" or "Where…?".
    if (words.length < (fillIn || shortAnswer(pack.id, concept.id) ? 1 : 2)) {
      message = "Write a few words about this idea, then check again.";
    } else if (source) {
      message = source === "hint" ? HINT_COPY_FEEDBACK : COPIED_FEEDBACK;
    } else {
      let text = answer.answer_text;
      let read = tokens;
      // One word stands for the sentence the question asks for: "interpret" is "The courts
      // interpret the laws.", so the rule can tell "interpret" from "make".
      if (tokens.filter((t) => !ARTICLES.has(t.norm)).length === 1 && !unsureWords(tokens, text).size) {
        const sentence = shortSentence(pack.id, concept.id, text.trim().replace(/[.!]+$/, ""));
        if (sentence) {
          text = sentence;
          read = tokenize(sentence);
        }
      }
      // "I do not know what glycolysis means" names a term and states nothing.
      const unsure = unsureWords(read, text);
      const said = read.filter((t) => !unsure.has(t.start));
      const graded = grade(pack, text, said, "marrow").concepts;
      const found = graded.find((g) => g.concept.id === concept.id)!;
      const strict = grade(pack, text, said, "rigid").concepts.find((g) => g.concept.id === concept.id)!;
      const single = new Set(
        graded.flatMap((g) => g.hits.filter((h) => !h.surface.trim().includes(" ")).map((h) => h.start)),
      );
      let verdict = relationVerdict(pack.id, concept.id, graded, said, text);
      if (verdict === null && fillIn) verdict = fillsBlanks(concept, found, graded, said);
      // A rule reads a denial with the phrase it denies, closer than the grader's own check of
      // the denial's clause.
      const ruled = verdict !== null || namesAnswer(pack.id, concept.id);
      const conflict =
        (found.denied && !ruled) ||
        verdict === "against" ||
        reversedIdeas(graded, said).has(concept.id) ||
        misstated(pack, text, said, graded).has(concept.id);
      const answered = verdict === null ? answersQuestion(concept, found, said) : verdict === "said";
      if (conflict) {
        message = new Set(said.map((t) => t.sentence)).size > 1
          ? "Check the claims together. One part conflicts with the lesson. " +
            "Try one consistent explanation. " + concept.plain_definition
          : reversedFeedback(concept.plain_definition);
      } else if (unsure.size && !found.hits.length && !answered) {
        message = UNSURE_FEEDBACK;
      } else if (
        !(fillIn || namesAnswer(pack.id, concept.id)) &&
        !answered &&
        said.every((t) => single.has(t.start) || ARTICLES.has(t.norm) || FILLER.has(t.norm))
      ) {
        message = LISTED_FEEDBACK;
      } else if (answered === false) {
        // The question asks what happens; a key term alone does not say it. A fill-in question
        // gets the first-letter hint again.
        const named = words.length >= SENTENCE_WORDS ? unmatchedFeedback : namedFeedback;
        // Key terms the one-word sentence supplied were not named by the learner.
        const own = found.hits.length > 0 && text === answer.answer_text;
        message = own && !fillIn ? named(concept.micro_check.prompt) : feedback(concept, before, own, []);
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
