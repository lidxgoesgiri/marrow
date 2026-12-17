// Mirror of backend/app/audit/semantic_engine.py: grade a recall against a study pack's answer
// key. Keep the order of operations identical so both engines produce the same numbers.

import type { AntiGamingFlag, CausalLink, ConceptNode, KeyTerm, StudyPack } from "@/lib/api/types";
import {
  type Reason,
  INDONESIAN,
  INDONESIAN_ONLY,
  type Token,
  classify,
  contentTokens,
  cpLen,
  fold,
  osaDistance,
  sentenceSpans,
  stem,
  termKey,
  tokenize,
  translate,
} from "./normalize";

export type Mode = "rigid" | "marrow";

export const RANK: Record<Reason, number> = {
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
const ARROWS = /->|→|=>/;
// Words before a passive verb: "is slowed by" names the doer after the verb.
const PASSIVE = new Set("is are was were be been being get gets got gotten getting".split(" "));
// The cause comes first ("glucose and oxygen turn into ATP"), unless one of these names it after
// the effect: "ATP is made from glucose".
const BACKWARD = new Set("because from by since karena dari oleh porque por".split(" "));
// Marks that relate ideas in note form ("glucose + o2 -> atp"); longest first, so "=>" is one mark.
const RELATION_MARKS = /->|=>|→|=|\+|:/g;
// Words and marks that only join listed items: "glucose and oxygen and ATP", "glucose + oxygen".
const LIST_JOINS = new Set("and dan y e or atau o u plus".split(" "));
const LIST_MARKS = ["+", ":"];
// Articles and possessives add no explanation: "the glucose the oxygen" is still a list.
export const ARTICLES = new Set(
  "a an the this these those my your our their his her its some any si sang para el la los las un una unos unas su sus".split(
    " ",
  ),
);
// Indonesian function words that Spanish does not share: they mark an Indonesian sentence.
const INDONESIAN_GLUE = new Set([...INDONESIAN].filter((w) => w !== "para" && w !== "si" && w !== "ya"));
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
  (
    "not no never cannot without t wrong false incorrect tidak bukan tak nggak gak salah nunca " +
    "nobody nothing none neither nor"
  ).split(" "),
);
// "Voltage is not the push" does not state the push: a key term right after one of these
// earns nothing. Kept narrow ("no" and "without" often start a true statement).
export const DENIALS = new Set("not never t tidak bukan tak nggak gak nunca".split(" "));

// Other words allowed between two words of a misconception: "glucose and oxygen come out".
const MISCONCEPTION_GAP = 2;
const NUMBERS = new Map<string, number>(
  [
    "one satu",
    "two dua dos",
    "three tiga tres",
    "four empat cuatro",
    "five lima cinco",
    "six enam seis",
    "seven tujuh siete",
    "eight delapan ocho",
    "nine sembilan nueve",
    "ten sepuluh diez",
  ].flatMap((words, i) => words.split(" ").map((w) => [w, i + 1] as [string, number])),
);
// "One" is as often a pronoun as a number: it only counts right before a unit or a key term.
const ONES = new Set(["one", "satu"]);
const UNITS = new Set(["molecule", "molekul"]);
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
// How far before a misconception, a count or a direction word a negation still reaches.
const NEGATION_REACH = 3;
// How close a direction word stands to the key term it is about, in one clause.
const DIRECTION_REACH = 3;

const TOO_SHORT_CAP = 15;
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
  // Every clause about this idea denies one of its words: "glucose is never split
  // during glycolysis". False when another clause states the idea without a denial:
  // "resistance does not block the current, it reduces it".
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

/**
 * The word and the base forms an -ing, -ed or -ies ending can come from: "making" and "makes"
 * both give "make", "carried" and "carries" both give "carry".
 */
function lemmas(stem: string): Set<string> {
  const forms = new Set([stem]);
  // stem() leaves "carrie" of "carries".
  if (stem.endsWith("ie") && cpLen(stem) >= 5) forms.add(stem.slice(0, -2) + "y");
  for (const ending of ["ing", "ed"]) {
    if (!stem.endsWith(ending)) continue;
    const base = stem.slice(0, -ending.length);
    const letters = Array.from(base);
    if (letters.length < 3) continue;
    forms.add(base).add(base + "e");
    // "splitting", "stopped"
    if (letters[letters.length - 1] === letters[letters.length - 2]) forms.add(letters.slice(0, -1).join(""));
    // "carried"
    if (base.endsWith("i")) forms.add(base.slice(0, -1) + "y");
  }
  return forms;
}

/**
 * The same word, or the same word with another ending: both graders accept "passing laws" for
 * "passes laws", as they accept a plural.
 */
function same(learner: string, target: string): boolean {
  if (learner === target) return true;
  const theirs = lemmas(target);
  return [...lemmas(learner)].some((form) => theirs.has(form));
}

function word(
  learner: string,
  target: string,
  translated: string | null,
  known: Set<string>,
): Reason | null {
  if (same(learner, target)) return "exact";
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
    if (mode === "rigid") return window.every((w, i) => same(w.stem, stems[i])) ? "exact" : null;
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
  const lastEffect = new Map<number, number>();
  for (const effect of graded.get(link.effect_concept_id)!.hits) {
    const spans = effectSpans.get(effect.sentence) ?? new Set<string>();
    effectSpans.set(effect.sentence, spans.add(`${effect.start}:${effect.end}`));
    lastEffect.set(effect.sentence, Math.max(effect.start, lastEffect.get(effect.sentence) ?? -1));
  }
  const candidates = new Set<number>();
  const forward = new Set<number>();
  for (const cause of graded.get(link.cause_concept_id)!.hits) {
    const own = `${cause.start}:${cause.end}`;
    if ([...(effectSpans.get(cause.sentence) ?? [])].some((span) => span !== own)) {
      candidates.add(cause.sentence);
    }
    if (cause.start < (lastEffect.get(cause.sentence) ?? -1)) forward.add(cause.sentence);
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
    if (!forward.has(index) && !bySentence.get(index)!.some((t) => BACKWARD.has(t.norm))) continue;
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

/** Where `want` begins and ends inside `have`: in order, at most MISCONCEPTION_GAP words between. */
function starts(want: string[], have: string[]): [number, number][] {
  const found: [number, number][] = [];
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
    if (ok) found.push([first, at]);
  }
  return found;
}

/**
 * A negation among words[first..last] or up to NEGATION_REACH words before them, in the same
 * clause: "I am not joking, glycolysis makes glucose" still says glycolysis makes it.
 */
function negated(words: Token[], first: number, last: number): boolean {
  let start = first;
  while (start > 0 && first - start < NEGATION_REACH && words[start - 1].clause === words[first].clause) {
    start -= 1;
  }
  return words.slice(start, last + 1).some((t) => NEGATIONS.has(t.norm));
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
      for (const [start] of starts(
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
 * A negation in or just before the misconception leaves it alone: "the president does not make
 * laws" is right.
 */
export function misstated(pack: StudyPack, text: string, tokens: Token[], graded: ConceptGrade[]): Set<string> {
  const sentences = new Map<number, Token[]>();
  for (const token of tokens) {
    const list = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, list);
    list.push(token);
  }
  const stated: [Token[], string[]][] = [...sentences.values()].map((words) => [words, words.map((t) => t.stem)]);
  // A misspelled or translated key term, read as the word the grader took it for: "gluksa" is
  // glucose. Not right after "is" or "got": "the curent is slowd by resistance" stays passive.
  const readAs = new Map<number, [number, string[]]>();
  for (const g of graded) {
    for (const hit of g.hits) {
      if (hit.reason !== "exact" && !readAs.has(hit.start)) {
        readAs.set(hit.start, [hit.end, contentTokens(tokenize(hit.form)).map((t) => t.stem)]);
      }
    }
  }
  // Also compare in English, and product phrases without the unit in "two molecules of ...",
  // once as written and once with those key terms read. An arrow reads as "into":
  // "co2 + watr -> gluksa". Keep the original words for counts and lesson-specific phrases.
  const candidates = [...stated];
  for (const [words] of stated) {
    const english: [Token[], string[]] = [[], []];
    const read: [Token[], string[]] = [[], []];
    let inside = -1;
    words.forEach((t, i) => {
      if (i && ARROWS.test(text.slice(words[i - 1].end, t.start))) {
        for (const [kept, said] of [english, read]) {
          kept.push(t);
          said.push("into");
        }
      }
      if (UNITS.has(t.stem)) return;
      // "karbondioksida" is two English words: "carbon dioxide".
      const written = t.stem === "jadi" || t.stem === "menjadi" ? "into" : translate(t.norm) ?? t.stem;
      const plain = written.split(" ").map((word) => stem(word));
      let heard = plain;
      const mapped = readAs.get(t.start);
      if (mapped && !(i && PASSIVE.has(words[i - 1].norm))) [inside, heard] = mapped;
      else if (t.start < inside) heard = [];
      for (const [[kept, said], stems] of [
        [english, plain],
        [read, heard],
      ] as const) {
        for (const word of stems) {
          kept.push(t);
          said.push(word);
        }
      }
    });
    candidates.push(english, read);
  }
  const found = new Set<string>();
  for (const concept of pack.concepts) {
    for (const phrase of concept.misconceptions ?? []) {
      const want = tokenize(phrase).map((t) => t.stem);
      if (
        want.length &&
        candidates.some(([words, have]) => starts(want, have).some(([first, last]) => !negated(words, first, last)))
      ) {
        found.add(concept.id);
      }
    }
    const counts = concept.counts ?? [];
    if (!counts.length) continue;
    // A wrong number right in front of one of the idea's words: "six molecules of pyruvate".
    const own = new Set(
      concept.key_terms.flatMap((kt) => forms(kt).filter((f) => f.stems.length === 1).map((f) => f.stems[0])),
    );
    for (const [words, have] of stated) {
      have.forEach((word, i) => {
        const value = numberOf(word);
        const after = have.slice(i + 1, i + 1 + COUNT_REACH);
        if (value === undefined || counts.includes(value) || !after.length) return;
        if (ONES.has(word) && !own.has(after[0]) && !UNITS.has(after[0])) return;
        if (!NOT_A_COUNT.has(after[0]) && after.some((w) => own.has(w)) && !negated(words, i, i)) {
          found.add(concept.id);
        }
      });
    }
  }
  return found;
}

export function grade(pack: StudyPack, text: string, tokens: Token[], mode: Mode): Grading {
  const words = contentTokens(tokens);
  const indonesian = new Set(tokens.filter((t) => INDONESIAN_GLUE.has(t.norm)).map((t) => t.sentence));
  const english = words.map((w) => {
    const found =
      mode === "marrow"
        ? translate(w.norm) ?? (indonesian.has(w.sentence) ? INDONESIAN_ONLY.get(w.norm) ?? null : null)
        : null;
    return found ? termKey(found) : null;
  });
  const known = new Set(lessonPieces(pack).flatMap((piece) => tokenize(piece).map((t) => t.stem)));
  const denied = deniedWords(tokens);
  const clause = new Map(tokens.map((t) => [t.start, t.clause]));
  const following = new Map<number, number>();
  tokens.slice(1).forEach((b, i) => {
    if (tokens[i].sentence === b.sentence) following.set(tokens[i].end, b.start);
  });
  const saidNo = new Map<number, Set<string>>();
  for (const token of denied.values()) {
    // "Not smaller, it is bigger" turns a direction round; reversedIdeas reads it.
    if (UP.has(token.stem) || DOWN.has(token.stem)) continue;
    const stems = saidNo.get(token.clause) ?? new Set<string>();
    saidNo.set(token.clause, stems);
    stems.add(token.stem);
    const foundWord = translate(token.norm);
    if (foundWord) stems.add(termKey(foundWord));
  }
  const graded = pack.concepts.map((concept): ConceptGrade => {
    const hits: Hit[] = [];
    const covered: string[] = [];
    const missing: string[] = [];
    const own = new Set<string>();
    const numbers = new Set<string>();
    const byTerm = new Map<string, Hit[]>();
    for (const keyTerm of concept.key_terms) {
      for (const form of forms(keyTerm)) {
        for (const stem of form.stems) own.add(stem);
        if (form.stems.every((word) => numberOf(word) !== undefined)) numbers.add(form.phrase);
      }
      byTerm.set(keyTerm.term, find(keyTerm, words, english, text, mode, known).filter((h) => !denied.has(h.start)));
    }
    for (const keyTerm of concept.key_terms) {
      const others = [...byTerm].filter(([term]) => term !== keyTerm.term).flatMap(([, found]) => found);
      // A number names nothing alone: it needs another key term of the idea in its sentence,
      // right after it when misspelled ("thre branches", not "Trees have branches").
      // "I have three cats" is not about three branches.
      const found = byTerm.get(keyTerm.term)!.filter(
        (h) =>
          !numbers.has(h.form) ||
          (h.reason === "phonetic_match" || h.reason === "edit_distance"
            ? others.some((o) => o.start === following.get(h.end))
            : others.some((o) => o.sentence === h.sentence)),
      );
      hits.push(...found);
      (found.length ? covered : missing).push(keyTerm.term);
    }
    hits.sort((a, b) => a.start - b.start);
    const refused = new Set(
      [...saidNo].filter(([, stems]) => [...stems].some((s) => own.has(s))).map(([at]) => at),
    );
    return {
      concept,
      hits,
      covered,
      missing,
      denied: hits.length > 0 && hits.every((h) => refused.has(clause.get(h.start)!)),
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

export const lessonPieces = (pack: StudyPack): string[] => [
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
        const starts = g.hits
          .filter((h) => h.sentence === sentence && h.keyTerm !== keyTerm.term)
          .map((h) => h.start);
        const index = new Map(words.map((t, i) => [t.start, i]));
        const near = starts.flatMap((start) => (index.has(start) ? [index.get(start)!] : []));
        // The mirror case, "less resistance, less current", only when the first direction
        // word comes before the key terms: "resistance lowers the current, so it is smaller"
        // is correct.
        for (const [same, other] of [
          [opposite, expected],
          [expected, opposite],
        ]) {
          const mirror = same === expected;
          if (!mirror && g.covered.includes(keyTerm.term)) continue;
          // A direction word is about a key term next to it: in "smaller resistance, there is
          // less opposition to the current" the "less" is about opposition.
          const at = words.flatMap((t, i) =>
            same.has(t.stem) &&
            near.some((j) => Math.abs(i - j) <= DIRECTION_REACH && words[j].clause === t.clause)
              ? [i]
              : [],
          );
          const marks = at.map((i) => words[i].start);
          const last = marks[marks.length - 1];
          // A negation only counts near a direction word: "with no change, so if resistance
          // goes up, current goes up" is still backwards.
          const cleared = at.some((i) => negated(words, i, i)) || words.some((t) => other.has(t.stem));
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

/**
 * Mostly the lesson's own words, or many long runs of them. A sentence that is one of the
 * key-idea labels does not count: the app shows the labels to be remembered, so saying them back
 * is the goal, even where the lesson uses the same words.
 */
export function copiedFromLesson(pack: StudyPack, allTokens: Token[], minTokens = 12): boolean {
  const labels = new Set(pack.concepts.map((c) => tokenize(c.label).map((t) => t.norm).join(KEY_SEP)));
  const sentences = new Map<number, string[]>();
  for (const token of allTokens) {
    const norms = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, norms);
    norms.push(token.norm);
  }
  const tokens = allTokens.filter((t) => !labels.has(sentences.get(t.sentence)!.join(KEY_SEP)));
  if (tokens.length < minTokens) return false;
  const pieces = lessonPieces(pack).map((piece) => tokenize(piece).map((t) => t.norm));
  const known = new Set(pieces.flatMap(runs));
  const mine = shingles(tokens);
  if (mine.length && mine.filter((s) => known.has(s)).length / mine.length >= COPY_RATIO) {
    return true;
  }
  // Pasted text padded with junk or filler words, or cut into short pieces, still repeats the
  // lesson's runs once the words the lesson never uses are left out.
  const lesson = new Set(pieces.flat());
  const kept = tokens.map((t) => t.norm).filter((norm) => lesson.has(norm));
  return runs(kept).filter((run) => known.has(run)).length >= COPY_RUNS;
}

function keywordList(text: string, tokens: Token[], words: Token[], spans: [number, number][]): boolean {
  if (!tokens.length) return false;
  // Joining words and relation marks in everything written: "Notes:" does not explain a list.
  const marks = text.match(RELATION_MARKS) ?? [];
  // Direction words state a relationship too: "resistance goes up, current goes down".
  // So do cause-and-effect verbs, in any language: "makes the laws", "DPR membuat".
  const glue = tokens.filter(
    (t) =>
      (t.stop && !ARTICLES.has(t.norm)) ||
      UP.has(t.norm) ||
      DOWN.has(t.norm) ||
      CAUSAL_WORDS.has(t.norm) ||
      CAUSAL_WORDS.has(translate(t.norm) ?? ""),
  );
  const listing = words.length >= 5 && (marks.length + glue.length) / (tokens.length + marks.length) < 0.15;
  const repeating =
    tokens.length > 12 && new Set(tokens.map((t) => t.norm)).size / tokens.length < 0.35;
  // Key terms joined only by "and" or "+" are a list too: "glucose and oxygen and ATP and ...".
  const named = words.filter((w) => spans.some(([start, end]) => start <= w.start && w.start < end)).length;
  const joined =
    words.length >= 5 &&
    5 * named >= 4 * words.length &&
    marks.every((mark) => LIST_MARKS.includes(mark)) &&
    glue.every((t) => LIST_JOINS.has(t.norm));
  return listing || repeating || joined;
}

/**
 * Anti-gaming checks. The cap applies to both graders, so the comparison stays fair.
 * `spans` are the [start, end] offsets of the key terms found.
 */
export function screen(
  pack: StudyPack,
  text: string,
  tokens: Token[],
  spans: [number, number][],
): { flags: AntiGamingFlag[]; cap: number } {
  const words = contentTokens(tokens);
  const flags: AntiGamingFlag[] = [];
  let cap = 100;
  if (words.filter((w) => cpLen(w.norm) >= 2).length < 4) {
    flags.push("too_short_to_verify");
    cap = Math.min(cap, TOO_SHORT_CAP);
  }
  // A copy earns nothing: the report blanks every idea it names.
  if (copiedFromLesson(pack, tokens)) flags.push("copied_from_lesson");
  // Text with no key term in it is not a list of key words; it already scores 0.
  if (spans.length && keywordList(text, tokens, words, spans)) {
    flags.push("keyword_list_without_explanation");
    cap = Math.min(cap, KEYWORD_LIST_CAP);
  }
  return { flags, cap };
}
