// Mirror of backend/app/audit/semantic_engine.py: grade a recall against a study pack's answer
// key. Keep the order of operations identical so both engines produce the same numbers.

import type { AntiGamingFlag, CausalLink, ConceptNode, KeyTerm, StudyPack } from "@/lib/api/types";
import {
  type Reason,
  type Token,
  classify,
  contentTokens,
  cpLen,
  fold,
  osaDistance,
  sentenceSpans,
  termKey,
  tokenize,
  translate,
} from "./normalize";

export type Mode = "rigid" | "marrow";

const RANK: Record<Reason, number> = {
  exact: 0,
  ocr_noise_fix: 1,
  bilingual_codeswitch: 2,
  phonetic_match: 3,
  edit_distance: 4,
};

export const CAUSAL_WORDS = new Set(
  `because so therefore then if when make makes made produce produces produced create creates
  release releases give gives cause causes lead leads turn turns become becomes push pushes drive
  drives allow allows stop stops prevent prevents result results limit limits keep keeps`.split(/\s+/),
);
const CAUSAL_SYMBOLS = ["->", "→", "=>", "="];
// Marks that relate ideas in note form ("glucose + o2 -> atp"); longest first, so "=>" is one mark.
const RELATION_MARKS = /->|=>|→|=|\+|:/g;
// Articles and possessives add no explanation: "the glucose the oxygen" is still a list.
export const ARTICLES = new Set(
  "a an the this these those my your our their his her its some any si sang para el la los las un una unos unas su sus".split(
    " ",
  ),
);
// Lowest common multiple of 1..6, the most key terms a concept can have.
const TERM_LCM = 60;
const COPY_RATIO = 0.8;
// Four-word runs shared with the lesson that mark a paste, even padded or cut into pieces.
const COPY_RUNS = 25;
// Direction words as stems, with the Indonesian and Spanish ones learners mix in.
const UP = new Set(
  `increase increased increasing up more higher rise rising grow growing bigger larger greater
  faster stronger
  naik bertambah meningkat sube aumenta mayor`.split(/\s+/),
);
const DOWN = new Set(
  `decrease decreased decreasing down less lower drop dropping fall falling smaller fewer reduce
  reduced slower weaker
  turun berkurang menurun baja disminuye menos menor`.split(/\s+/),
);
// "t" is what the tokenizer leaves of "doesn't" and "isn't".
const NEGATIONS = new Set(
  "not no never cannot without t wrong false incorrect tidak bukan tak nggak gak salah nunca".split(" "),
);
// "Voltage is not the push" does not state the push: a key term right after one of these
// earns nothing. Kept narrow ("no" and "without" often start a true statement).
export const DENIALS = new Set("not never t tidak bukan tak nggak gak nunca".split(" "));

// Other words allowed between two words of a misconception: "glucose and oxygen come out".
const MISCONCEPTION_GAP = 2;
// "One" is left out: it is as often a pronoun as a number.
const NUMBERS = new Map<string, number>(
  [
    "two dua dos",
    "three tiga tres",
    "four empat cuatro",
    "five lima cinco",
    "six enam seis",
    "seven tujuh siete",
    "eight delapan ocho",
    "nine sembilan nueve",
    "ten sepuluh diez",
  ].flatMap((words, i) => words.split(" ").map((w) => [w, i + 2] as [string, number])),
);
// "Six-carbon glucose" counts atoms, not the thing the idea is about.
const NOT_A_COUNT = new Set(["carbon", "karbon"]);
// How far a number may stand before the key term it counts: "six molecules of pyruvate".
const COUNT_REACH = 3;
// A sentence that says the learner does not know states nothing, whatever terms it names.
const UNSURE = [
  "do not know",
  "don t know",
  "dont know",
  "no idea",
  "not sure",
  "unsure",
  "forgot",
  "forget",
  "idk",
  "tidak tahu",
  "nggak tahu",
  "gak tahu",
  "ga tahu",
  "tak tahu",
  "belum tahu",
  "kurang tahu",
  "lupa",
  "no se",
  "no lo se",
];
// A denial this close before an accepted word undoes it: "does not get broken".
const ACCEPT_REACH = 3;

const TOO_SHORT_CAP = 15;
const COPIED_CAP = 15;
const KEYWORD_LIST_CAP = 50;

export interface Hit {
  keyTerm: string; // answer-key term this counts for
  form: string; // the form that matched: the term or one of its aliases
  surface: string; // learner text exactly as written
  start: number;
  end: number;
  sentence: number;
  reason: Reason;
}

export interface ConceptGrade {
  concept: ConceptNode;
  hits: Hit[];
  covered: string[];
  missing: string[];
  // Every sentence about this idea denies one of its words: "glucose is never split
  // during glycolysis". False when another sentence states the idea without a denial.
  denied: boolean;
}

export interface Grading {
  concepts: ConceptGrade[];
  links: string[];
  score: number; // weighted share of covered key terms, 0-100, not rounded
}

const forms = (keyTerm: KeyTerm) =>
  [keyTerm.term, ...(keyTerm.aliases ?? [])].map((phrase) => {
    const stems = contentTokens(tokenize(phrase)).map((w) => w.stem);
    return { phrase, stems, joined: stems.join("") };
  });

function word(
  learner: string,
  target: string,
  translated: string | null,
  known: Set<string>,
): Reason | null {
  const reason = classify(learner, target, translated);
  // A word the lesson itself uses is spelled right: "every" is not a typo of "energy".
  if ((reason === "phonetic_match" || reason === "edit_distance") && known.has(learner)) return null;
  return reason;
}

function match(
  window: Token[],
  english: (string | null)[],
  stems: string[],
  joined: string,
  mode: Mode,
  known: Set<string>,
): Reason | null {
  if (window.length === stems.length) {
    if (mode === "rigid") return window.every((w, i) => w.stem === stems[i]) ? "exact" : null;
    // Word by word, so a two-word term needs both words: "powerful" alone is not "too powerful".
    const reasons = window.map((w, i) => word(w.stem, stems[i], english[i], known));
    if (reasons.some((r) => r === null)) return null;
    return (reasons as Reason[]).reduce((worst, r) => (RANK[r] > RANK[worst] ? r : worst));
  }
  // One word more or less than the key: a split or merged word ("mito chondria",
  // "carbondioxide", Spanish "dioxido"). Only a one-letter slip is forgiven.
  if (window.length === 1 && english[0] === joined) return "bilingual_codeswitch";
  const learner = window.map((w) => w.stem).join("");
  if (Math.abs(cpLen(learner) - cpLen(joined)) > 2) return null;
  if (learner === joined) return "edit_distance"; // only the spacing differs
  if (classify(learner, joined) === "ocr_noise_fix") return "ocr_noise_fix";
  if (cpLen(joined) >= 6 && osaDistance(learner, joined, 1) <= 1) return "edit_distance";
  return null;
}

function find(
  keyTerm: KeyTerm,
  words: Token[],
  english: (string | null)[],
  text: string,
  mode: Mode,
  known: Set<string>,
): Hit[] {
  const options = forms(keyTerm);
  const hits: Hit[] = [];
  let i = 0;
  while (i < words.length) {
    let best: { reason: Reason; phrase: string; window: Token[] } | null = null;
    for (const { phrase, stems, joined } of options) {
      const size = stems.length;
      const widths = mode === "rigid" ? [size] : [size, size + 1, size - 1];
      for (const width of widths) {
        if (width < 1 || i + width > words.length) continue;
        const window = words.slice(i, i + width);
        if (window[0].sentence !== window[window.length - 1].sentence) continue;
        const reason = match(window, english.slice(i, i + width), stems, joined, mode, known);
        if (reason && (best === null || RANK[reason] < RANK[best.reason])) {
          best = { reason, phrase, window };
        }
      }
    }
    if (best === null) {
      i += 1;
      continue;
    }
    const { reason, phrase, window } = best;
    const start = window[0].start;
    const end = window[window.length - 1].end;
    hits.push({
      keyTerm: keyTerm.term,
      form: phrase,
      surface: text.slice(start, end),
      start,
      end,
      sentence: window[0].sentence,
      reason,
    });
    i += window.length;
  }
  return hits;
}

// Python's \w: Unicode letters, numbers and "_".
const isWord = (c: number | undefined) =>
  c !== undefined && /[\p{L}\p{N}_]/u.test(String.fromCodePoint(c));

/** re.search(rf"\b{re.escape(phrase)}\b", text) with Python's Unicode word boundaries. */
function hasWholePhrase(text: string, phrase: string): boolean {
  const boundary = (at: number) => {
    // The code point that ends at `at` starts one unit earlier when it is a surrogate pair.
    const pair = at > 1 && text.codePointAt(at - 2)! > 0xffff;
    const prev = at > 0 ? text.codePointAt(pair ? at - 2 : at - 1) : undefined;
    return isWord(prev) !== isWord(text.codePointAt(at));
  };
  for (let at = text.indexOf(phrase); at !== -1; at = text.indexOf(phrase, at + 1)) {
    if (boundary(at) && boundary(at + phrase.length)) return true;
  }
  return false;
}

function hasConnector(link: CausalLink, sentence: string, tokens: Token[]): boolean {
  if (CAUSAL_SYMBOLS.some((symbol) => sentence.includes(symbol))) return true;
  const words = new Set<string>();
  for (const t of tokens) words.add(t.norm).add(t.stem);
  for (const t of tokens) {
    const english = translate(t.norm);
    if (english) words.add(english);
  }
  for (const word of words) if (CAUSAL_WORDS.has(word)) return true;
  const folded = fold(sentence);
  for (const connector of (link.connectors ?? []).map(fold)) {
    if (connector.includes(" ")) {
      if (hasWholePhrase(folded, connector)) return true;
    } else if (words.has(connector)) {
      return true;
    }
  }
  return false;
}

function explains(
  link: CausalLink,
  graded: Map<string, ConceptGrade>,
  text: string,
  tokens: Token[],
): boolean {
  // One pass per side, then one connector check per sentence: linear in the number of hits.
  const effectSpans = new Map<number, Set<string>>();
  for (const effect of graded.get(link.effect_concept_id)!.hits) {
    const spans = effectSpans.get(effect.sentence) ?? new Set<string>();
    effectSpans.set(effect.sentence, spans.add(`${effect.start}:${effect.end}`));
  }
  const candidates = new Set<number>();
  for (const cause of graded.get(link.cause_concept_id)!.hits) {
    const own = `${cause.start}:${cause.end}`;
    if ([...(effectSpans.get(cause.sentence) ?? [])].some((span) => span !== own)) {
      candidates.add(cause.sentence);
    }
  }
  if (candidates.size === 0) return false;
  const spans = sentenceSpans(text);
  const bySentence = new Map<number, Token[]>();
  for (const token of tokens) {
    const list = bySentence.get(token.sentence) ?? [];
    bySentence.set(token.sentence, list);
    list.push(token);
  }
  for (const index of [...candidates].sort((a, b) => a - b)) {
    const [start, end] = spans[index];
    if (hasConnector(link, text.slice(start, end), bySentence.get(index)!)) return true;
  }
  return false;
}

/** Starts of words that directly follow a denial, articles aside: "not the push". */
function deniedWords(tokens: Token[]): Map<number, Token> {
  const denied = new Map<number, Token>();
  let before: Token | null = null;
  for (const token of tokens) {
    if (before && before.sentence === token.sentence && DENIALS.has(before.norm)) denied.set(token.start, token);
    if (!ARTICLES.has(token.norm)) before = token;
  }
  return denied;
}

/** Where `want` begins inside `have`: in order, at most MISCONCEPTION_GAP words between. */
function starts(want: string[], have: string[]): number[] {
  const found: number[] = [];
  for (let first = 0; first < have.length; first++) {
    if (have[first] !== want[0]) continue;
    let at = first;
    let ok = true;
    for (const word of want.slice(1)) {
      const reach = Math.min(at + 2 + MISCONCEPTION_GAP, have.length);
      let next = -1;
      for (let j = at + 1; j < reach; j++) {
        if (have[j] === word) {
          next = j;
          break;
        }
      }
      if (next < 0) {
        ok = false;
        break;
      }
      at = next;
    }
    if (ok) found.push(first);
  }
  return found;
}

function numberOf(stem: string): number | undefined {
  return /^[0-9]{1,3}$/.test(stem) ? Number(stem) : NUMBERS.get(stem);
}

function bySentence(tokens: Token[]): Map<number, Token[]> {
  const sentences = new Map<number, Token[]>();
  for (const token of tokens) {
    const list = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, list);
    list.push(token);
  }
  return sentences;
}

/** Sentences in which the learner says they do not know. */
export function unsureSentences(tokens: Token[]): Set<number> {
  const unsure = new Set<number>();
  for (const [sentence, words] of bySentence(tokens)) {
    const line = ` ${words.map((t) => t.norm).join(" ")} `;
    if (UNSURE.some((phrase) => line.includes(` ${phrase} `))) unsure.add(sentence);
  }
  return unsure;
}

/**
 * Whether the answer says what the idea's question asks for. Null: the lesson has no list.
 * A key term matched under one of the accepted forms counts, however it was spelled.
 */
export function answersQuestion(concept: ConceptNode, found: ConceptGrade, tokens: Token[]): boolean | null {
  const accepts = concept.micro_check.accepts ?? [];
  if (!accepts.length) return null;
  if (found.hits.some((hit) => accepts.includes(hit.form))) return true;
  const sentences = [...bySentence(tokens).values()];
  for (const phrase of accepts) {
    const want = tokenize(phrase).map((t) => t.stem);
    for (const words of sentences) {
      for (const start of starts(
        want,
        words.map((t) => t.stem),
      )) {
        const before = words.slice(Math.max(0, start - ACCEPT_REACH), start);
        if (!before.some((t) => DENIALS.has(t.norm) || t.norm === "cannot")) return true;
      }
    }
  }
  return false;
}

/**
 * Ideas the recall contradicts with one of the lesson's listed misconceptions.
 * A sentence with a negation is left alone: "the president does not make laws" is right.
 */
export function misstated(pack: StudyPack, tokens: Token[]): Set<string> {
  const sentences = new Map<number, Token[]>();
  for (const token of tokens) {
    const list = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, list);
    list.push(token);
  }
  const stated = [...sentences.values()]
    .filter((words) => !words.some((t) => NEGATIONS.has(t.norm)))
    .map((words) => words.map((t) => t.stem));
  const found = new Set<string>();
  for (const concept of pack.concepts) {
    // Ignore counting units for product phrases, but keep the original words for number checks.
    const candidates = concept.counts?.length
      ? stated.concat(stated.map((words) => words
          .filter((word) => word !== "molecule" && word !== "molekul")
          .map((word) => word === "jadi" || word === "menjadi" ? "into" : translate(word) ?? word)))
      : stated;
    for (const phrase of concept.misconceptions ?? []) {
      const want = tokenize(phrase).map((t) => t.stem);
      if (want.length && candidates.some((have) => starts(want, have).length)) found.add(concept.id);
    }
    const counts = concept.counts ?? [];
    if (!counts.length) continue;
    // A wrong number right in front of one of the idea's words: "six molecules of pyruvate".
    const own = new Set(
      concept.key_terms.flatMap((kt) => forms(kt).filter((f) => f.stems.length === 1).map((f) => f.stems[0])),
    );
    for (const have of stated) {
      have.forEach((stem, i) => {
        const value = numberOf(stem);
        const after = have.slice(i + 1, i + 1 + COUNT_REACH);
        if (value === undefined || counts.includes(value) || !after.length) return;
        if (!NOT_A_COUNT.has(after[0]) && after.some((w) => own.has(w))) found.add(concept.id);
      });
    }
  }
  return found;
}

export function grade(pack: StudyPack, text: string, tokens: Token[], mode: Mode): Grading {
  const words = contentTokens(tokens);
  const english = words.map((w) => {
    const found = mode === "marrow" ? translate(w.norm) : null;
    return found ? termKey(found) : null;
  });
  const known = new Set(lessonPieces(pack).flatMap((piece) => tokenize(piece).map((t) => t.stem)));
  const denied = deniedWords(tokens);
  const saidNo = new Map<number, Set<string>>();
  for (const token of denied.values()) {
    // "Not smaller, it is bigger" turns a direction round; reversedIdeas reads it.
    if (UP.has(token.stem) || DOWN.has(token.stem)) continue;
    const stems = saidNo.get(token.sentence) ?? new Set<string>();
    saidNo.set(token.sentence, stems);
    stems.add(token.stem);
    const foundWord = translate(token.norm);
    if (foundWord) stems.add(termKey(foundWord));
  }
  const graded = pack.concepts.map((concept): ConceptGrade => {
    const hits: Hit[] = [];
    const covered: string[] = [];
    const missing: string[] = [];
    const own = new Set<string>();
    for (const keyTerm of concept.key_terms) {
      for (const form of forms(keyTerm)) for (const stem of form.stems) own.add(stem);
      const found = find(keyTerm, words, english, text, mode, known).filter((h) => !denied.has(h.start));
      hits.push(...found);
      (found.length ? covered : missing).push(keyTerm.term);
    }
    hits.sort((a, b) => a.start - b.start);
    const refused = new Set(
      [...saidNo].filter(([, stems]) => [...stems].some((s) => own.has(s))).map(([sentence]) => sentence),
    );
    return {
      concept,
      hits,
      covered,
      missing,
      denied: hits.length > 0 && hits.every((h) => refused.has(h.sentence)),
    };
  });
  const score = weightedPercent(
    graded.map((g) => [g.concept.weight, g.covered.length, g.concept.key_terms.length]),
  );
  const byId = new Map(graded.map((g) => [g.concept.id, g]));
  const links = (pack.causal_links ?? [])
    .filter((link) => explains(link, byId, text, tokens))
    .map((link) => link.id);
  return { concepts: graded, links, score };
}

const lessonPieces = (pack: StudyPack): string[] => [
  pack.title,
  pack.source_text,
  ...pack.concepts.flatMap((c) => [
    c.label,
    c.plain_definition,
    c.micro_check.prompt,
    c.micro_check.plain_hint,
  ]),
];

/**
 * Ideas the recall states backwards: "more resistance, more current".
 *
 * Only fires when the idea's direction word (say "decreases") is absent and one sentence
 * holds all its other key terms and two opposite direction words with a key term between
 * them ("more and more resistance" is one side, not two). Any word of the expected
 * direction, a negation, or a key term of another idea ("voltage up, resistance the same,
 * current up" is correct) clears the sentence.
 * A cautious rule: it misses some reversals rather than accuse a correct answer.
 */
export function reversedIdeas(graded: ConceptGrade[], tokens: Token[]): Set<string> {
  const bySentence = new Map<number, Token[]>();
  for (const token of tokens) {
    const list = bySentence.get(token.sentence) ?? [];
    bySentence.set(token.sentence, list);
    list.push(token);
  }
  const mentioned = new Map<number, Hit[]>();
  for (const g of graded) {
    for (const hit of g.hits) {
      const list = mentioned.get(hit.sentence) ?? [];
      mentioned.set(hit.sentence, list);
      list.push(hit);
    }
  }
  const found = new Set<string>();
  for (const g of graded) {
    const own = new Set(g.concept.key_terms.map((kt) => kt.term));
    for (const keyTerm of g.concept.key_terms) {
      const stems = contentTokens(tokenize(keyTerm.term)).map((w) => w.stem);
      if (stems.length !== 1) continue;
      const opposite = DOWN.has(stems[0]) ? UP : UP.has(stems[0]) ? DOWN : null;
      const expected = opposite === UP ? DOWN : UP;
      const others = [...own].filter((term) => term !== keyTerm.term);
      if (opposite === null || !others.length) continue;
      const seen = new Map<number, Set<string>>();
      for (const hit of g.hits) {
        seen.set(hit.sentence, (seen.get(hit.sentence) ?? new Set<string>()).add(hit.keyTerm));
      }
      for (const [sentence, terms] of seen) {
        const words = bySentence.get(sentence) ?? [];
        const negated = words.some((t) => NEGATIONS.has(t.norm));
        const starts = g.hits
          .filter((h) => h.sentence === sentence && h.keyTerm !== keyTerm.term)
          .map((h) => h.start);
        // The mirror case, "less resistance, less current", only when the first direction
        // word comes before the key terms: "resistance lowers the current, so it is smaller"
        // is correct.
        for (const [same, other] of [
          [opposite, expected],
          [expected, opposite],
        ]) {
          const mirror = same === expected;
          if (!mirror && g.covered.includes(keyTerm.term)) continue;
          const marks = words.filter((t) => same.has(t.stem)).map((t) => t.start);
          const last = marks[marks.length - 1];
          const cleared = negated || words.some((t) => other.has(t.stem));
          const twoSides = marks.length > 0 && starts.some((start) => marks[0] < start && start < last);
          if (mirror && twoSides && marks[0] > Math.min(...starts)) continue;
          // A term of another idea only counts before the last direction word, where it
          // can be one of the two sides. "…because voltage pushes" after the claim does not.
          const outside =
            twoSides && mentioned.get(sentence)!.some((h) => !own.has(h.keyTerm) && h.start < last);
          if (others.every((term) => terms.has(term)) && !outside && !cleared && twoSides) {
            found.add(g.concept.id);
          }
        }
      }
    }
  }
  return found;
}

/** The same grading with no credit for the given ideas. */
export function without(grading: Grading, conceptIds: Set<string>): Grading {
  if (!conceptIds.size) return grading;
  const concepts = grading.concepts.map((g) =>
    conceptIds.has(g.concept.id)
      ? { ...g, hits: [], covered: [], missing: g.concept.key_terms.map((kt) => kt.term) }
      : g,
  );
  const score = weightedPercent(
    concepts.map((g) => [g.concept.weight, g.covered.length, g.concept.key_terms.length]),
  );
  return { concepts, links: grading.links, score };
}

/**
 * 100 x the weighted share of covered key terms, from [weight, covered, total] per concept.
 * Integers and a single division, so the result is the same float as Python's.
 */
export function weightedPercent(parts: [number, number, number][]): number {
  let numerator = 0;
  let denominator = 0;
  for (const [weight, covered, total] of parts) {
    numerator += weight * covered * Math.floor(TERM_LCM / total);
    denominator += weight * TERM_LCM;
  }
  return (100 * numerator) / denominator;
}

const KEY_SEP = "\0";

const runs = (norms: string[]) =>
  Array.from({ length: Math.max(norms.length - 3, 0) }, (_, i) =>
    norms.slice(i, i + 4).join(KEY_SEP),
  );

/** Runs of four words inside one sentence, so pasted pieces are caught as easily as one paste. */
function shingles(tokens: Token[]): string[] {
  const bySentence = new Map<number, string[]>();
  for (const token of tokens) {
    const norms = bySentence.get(token.sentence) ?? [];
    bySentence.set(token.sentence, norms);
    norms.push(token.norm);
  }
  return [...bySentence.values()].flatMap(runs);
}

/** Mostly the lesson's own words, or many long runs of them. */
export function copiedFromLesson(pack: StudyPack, tokens: Token[], minTokens = 12): boolean {
  if (tokens.length < minTokens) return false;
  const known = new Set(lessonPieces(pack).flatMap((piece) => runs(tokenize(piece).map((t) => t.norm))));
  const mine = shingles(tokens);
  if (mine.length && mine.filter((s) => known.has(s)).length / mine.length >= COPY_RATIO) {
    return true;
  }
  // Pasted text padded with junk, or cut into short pieces, still repeats the lesson's runs.
  return runs(tokens.map((t) => t.norm)).filter((run) => known.has(run)).length >= COPY_RUNS;
}

function keywordList(text: string, tokens: Token[], words: Token[]): boolean {
  if (!tokens.length) return false;
  // Joining words and relation marks in everything written: "Notes:" does not explain a list.
  const marks = text.match(RELATION_MARKS)?.length ?? 0;
  // Direction words state a relationship too: "resistance goes up, current goes down".
  const glue =
    marks +
    tokens.filter((t) => (t.stop && !ARTICLES.has(t.norm)) || UP.has(t.norm) || DOWN.has(t.norm))
      .length;
  const listing = words.length >= 5 && glue / (tokens.length + marks) < 0.15;
  const repeating =
    tokens.length > 12 && new Set(tokens.map((t) => t.norm)).size / tokens.length < 0.35;
  return listing || repeating;
}

/** Anti-gaming checks. The cap applies to both graders, so the comparison stays fair. */
export function screen(
  pack: StudyPack,
  text: string,
  tokens: Token[],
  matched: boolean,
): { flags: AntiGamingFlag[]; cap: number } {
  const words = contentTokens(tokens);
  const flags: AntiGamingFlag[] = [];
  let cap = 100;
  if (words.filter((w) => cpLen(w.norm) >= 2).length < 4) {
    flags.push("too_short_to_verify");
    cap = Math.min(cap, TOO_SHORT_CAP);
  }
  if (copiedFromLesson(pack, tokens)) {
    flags.push("copied_from_lesson");
    cap = Math.min(cap, COPIED_CAP);
  }
  // Text with no key term in it is not a list of key words; it already scores 0.
  if (matched && keywordList(text, tokens, words)) {
    flags.push("keyword_list_without_explanation");
    cap = Math.min(cap, KEYWORD_LIST_CAP);
  }
  return { flags, cap };
}
