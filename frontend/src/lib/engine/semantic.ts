// Mirror of backend/app/audit/semantic_engine.py: grade a recall against a study pack's answer
// key. Keep the order of operations identical so both engines produce the same numbers.

import type { AntiGamingFlag, CausalLink, ConceptNode, KeyTerm, StudyPack } from "@/lib/api/types";
import {
  type Reason,
  INDONESIAN,
  INDONESIAN_ONLY,
  STOPWORDS,
  type Token,
  classify,
  contentTokens,
  cpLen,
  fold,
  osaDistance,
  sentenceSpans,
  soundsLike,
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
// Words that relate two things as "=" does: "Ohm's law says current equals voltage times ...".
const RELATION_WORDS = new Set("equals equal means mean says say berarti artinya".split(" "));
// Words and marks that only join listed items: "glucose and oxygen and ATP", "glucose + oxygen".
const LIST_JOINS = new Set("and dan y e or atau o u plus".split(" "));
const LIST_MARKS = ["+", ":"];
const EMPTY_PREDICATES = new Set([
  "are things", "is a thing", "are words", "is a word", "is a phrase", "exist", "are important",
  "is important", "matter", "matters", "are related", "is related", "are connected", "is connected",
  "are interesting", "is interesting",
]);
// Words that only pad an empty predicate: "are all important too", "matter as well".
const PADDING = new Set("all too also really very both so as well just".split(" "));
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
export const COPY_RATIO = 0.8;
// Four-word runs shared with the lesson that mark a paste, even padded or cut into pieces.
const COPY_RUNS = 25;
// Nearly every run from the lesson is a paste; so is most of the lesson text once padding is
// dropped. Recall that only stays close to the wording is capped instead.
const PASTE_RATIO = 0.9;
const COVER_RATIO = 0.6;
// Direction words as stems, with the Indonesian and Spanish ones learners mix in.
export const UP = new Set(
  `increase increased increasing up more higher rise rising rose raise raised raising grow
  growing bigger larger greater faster stronger add adds added adding
  double doubled doubling twice
  naik bertambah meningkat sube aumenta mayor`.split(/\s+/),
);
export const DOWN = new Set(
  `decrease decreased decreasing down less lower lowered lowering drop dropping fall falling
  smaller fewer reduce reduced reducing slower weaker halve halved halving half
  turun berkurang menurun baja disminuye menos menor`.split(/\s+/),
);
// Direction words read through a typo: "incrase" is "increase". Others only through a doubled or
// dropped letter ("upp", "biger"): "going" is one letter from "growing", "later" from "larger".
const TYPO_DIRECTIONS = (
  "increase increased increasing decrease decreased decreasing meningkat menurun bertambah " +
  "berkurang"
).split(" ");
// "t" is what the tokenizer leaves of "doesn't" and "isn't".
const NEGATIONS = new Set(
  (
    "not no never cannot without t wrong false incorrect tidak bukan tak nggak gak salah nunca " +
    "nobody nothing none neither nor"
  ).split(" "),
);
// "Voltage is not the push" does not state the push: the word right after one of these is
// what the learner denies. Kept narrow ("no" and "without" often start a true statement).
export const DENIALS = new Set("not never t tidak bukan tak nggak gak nunca".split(" "));
// Words that take back the rest of their clause: "glucose does not go into the cell",
// "no glucose goes in". "Without" is not one: "without checks, a branch gets too powerful".
const NEGATORS = new Set([...DENIALS, ..."cannot no nothing none nobody neither nor".split(" ")]);
// Two words that deny what follows them, as "not" does: "used up rather than stored".
const RATHER = new Set(["rather than", "instead of"]);
// A joining word starts a new statement inside a clause: "does not make laws but interprets
// them", "Congress makes laws and the president carries them out".
const JOINS = new Set(
  `and but so because which that who where when while then instead dan tapi tetapi namun
  sehingga karena yang y pero porque que`.split(/\s+/),
);
// Words that open a sentence by pointing back at the one before: "It is stored as ATP."
const REFERS = new Set(
  "it its they them their this these those that ini itu dia ia mereka ella ellos ellas esto eso".split(" "),
);
// Words by which a sentence adds to the one before: "Oxygen is also taken in."
const ALSO = new Set(["also", "juga", "tambien"]);

// Other words allowed between two words of a misconception: "glucose and oxygen come out".
const MISCONCEPTION_GAP = 2;
// A misconception does not reach across one of these: "what the cell takes in, while carbon
// dioxide and water are the waste" takes in no carbon dioxide.
const CONTRAST = new Set("while whereas but although though sedangkan tapi tetapi namun pero".split(" "));
// Words that open a new condition after a comma: "…, kalau hambatan naik".
const CONDITIONS = new Set("if when whenever because kalau jika apabila ketika karena cuando".split(" "));
// "Make sure" is "ensure": "the courts make sure laws follow the constitution" does not say the
// courts make laws.
const MAKE = new Set("make makes made making".split(" "));
const SURE = new Set(["sure", "certain"]);
export const NUMBERS = new Map<string, number>(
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
  "do not understand",
  "don t understand",
  "dont understand",
  "t understand",
  "not understand",
  "no clue",
  "no idea",
  "not sure",
  "not really sure",
  "unsure",
  "dunno",
  "donno",
  // Vague on purpose: "something about glucose", "they were in there somewhere".
  "something about",
  "something to do with",
  "kayaknya tentang",
  "sepertinya tentang",
  "in there somewhere",
  "somewhere in there",
  "i could not tell",
  "i couldn t tell",
  "i couldnt tell",
  "i cannot tell",
  "i can t tell",
  "i cant tell",
  // "I don't get how ..." (a question word follows, so "current does not get through" stays).
  "not get what",
  "not get how",
  "not get why",
  "t get what",
  "t get how",
  "t get why",
  "dont get what",
  "dont get how",
  "dont get why",
  // Saying the ideas cannot be explained, or only guessing: "they are confusing to me and I
  // cannot explain them", "…, I guess", "I really cannot say".
  "cannot explain",
  "can t explain",
  "cant explain",
  "could not explain",
  "couldn t explain",
  "confusing to me",
  "confuse me",
  "confuses me",
  "cannot say",
  "can t say",
  "cant say",
  "not certain",
  "i guess",
  "forgot",
  "forget",
  "forgotten",
  "idk",
  "not remember",
  "t remember",
  "cannot remember",
  "cant remember",
  "dont remember",
  "not recall",
  "t recall",
  "cannot recall",
  "cant recall",
  "dont recall",
  "tidak tahu",
  "nggak tahu",
  "gak tahu",
  "ga tahu",
  "tak tahu",
  "belum tahu",
  "kurang tahu",
  "tidak paham",
  "tidak mengerti",
  "belum paham",
  "kurang paham",
  "nggak ngerti",
  "gak ngerti",
  "tidak ingat",
  "nggak ingat",
  "gak ingat",
  "ga ingat",
  "tak ingat",
  "kurang ingat",
  "lupa",
  "no se",
  "no lo se",
  "no recuerdo",
  "no me acuerdo",
  "olvide",
  "ni idea",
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
  // The recall denies this idea: "glucose is never split during glycolysis". False when
  // another clause states the idea without a denial: "resistance does not block the
  // current, it reduces it".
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
  if (learner === "to" && target === "too") return "phonetic_match"; // only a "to" tooWords() let through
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
    // An "s" the stem cut off can be part of the sound: "glukows" is glucose.
    const reasons = window.map(
      (w, i) =>
        word(w.stem, stems[i], english[i], known) ??
        (word(w.norm, stems[i], english[i], known) === "phonetic_match" ? "phonetic_match" : null),
    );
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
        // A split or merged word is written in one place: in "laws and also makes" the
        // skipped words keep "laws" and "makes" from being "lawmakers".
        if (
          width !== size &&
          window.slice(1).some((b, k) => text.slice(window[k].end, b.start).replaceAll("-", "").trim())
        ) {
          continue;
        }
        // A merged or split word only when no part matches alone: "I like glucose"
        // is the word "glucose", not a split spelling of it.
        const parts: [number, Token[]][] = [
          [0, window.slice(0, size)],
          [width - size, window.slice(width - size)],
        ];
        if (
          width > size &&
          parts.some(([k, part]) => match(part, english.slice(i + k, i + k + size), stems, joined, mode, known))
        ) {
          continue;
        }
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

/** Where each "than" of "rather than" and "of" of "instead of" starts: it denies what follows. */
export function ratherThan(tokens: Token[]): Set<number> {
  const found = new Set<number>();
  tokens.forEach((b, i) => {
    const a = tokens[i - 1];
    if (a && a.sentence === b.sentence && RATHER.has(`${a.norm} ${b.norm}`)) found.add(b.start);
  });
  return found;
}

/**
 * A number per token for the statement it belongs to: its clause, cut again before each joining
 * word. "Congress makes laws and the president carries them out" holds two.
 */
export function statements(tokens: Token[]): number[] {
  const ids: number[] = [];
  tokens.forEach((token, i) => {
    const starts = i > 0 && (token.clause !== tokens[i - 1].clause || JOINS.has(token.norm));
    ids.push(ids.length ? ids[ids.length - 1] + (starts ? 1 : 0) : 0);
  });
  return ids;
}

/**
 * What negations reach, by where the words start: the rest of their statement ("do not go into
 * the cell"), and the word that directly follows a denial, articles aside, which names what is
 * denied ("not the push"), with the words its statement names before it where a key term starts
 * (`terms`): its subject. No subject when the statement names the cause after the denial: "the
 * current is not slowed by resistance" is about resistance.
 */
// A sentence that calls a claim false denies the claim: "It is false that the mitochondria
// release the energy", "It is not true that current is a flow of charge".
const FALSE_WORDS = new Set("false wrong untrue incorrect myth falso".split(" "));
const TRUE_WORDS = new Set("true correct right case cierto verdad".split(" "));
const CLAIM_WORDS = new Set(["that", "que"]);
// "…, but that is wrong", "That is a myth.": the words that point back at the claim.
const BACK_WORDS = new Set("that this which it".split(" "));
const BE = new Set(["is", "s", "was", "are", "were"]);

/** "that is wrong", "this is not true", "which is a myth", ending its clause. */
function falseFrame(tokens: Token[], i: number): boolean {
  let j = i + 1;
  if (j >= tokens.length || !BE.has(tokens[j].norm)) return false;
  j += 1;
  const negated = j < tokens.length && NEGATORS.has(tokens[j].norm);
  if (negated) j += 1;
  while (j < tokens.length && ["a", "an", "the"].includes(tokens[j].norm)) j += 1;
  if (j >= tokens.length || tokens[j].clause !== tokens[i].clause) return false;
  const word = tokens[j].norm;
  const ends = j + 1 === tokens.length || tokens[j + 1].clause !== tokens[i].clause;
  return ends && ((FALSE_WORDS.has(word) && !negated) || (TRUE_WORDS.has(word) && negated));
}

/**
 * The statements a sentence calls false: the "that …" after "is false" or "is not true", and
 * what comes before "but that is wrong", or the sentence before "That is a myth.".
 */
function calledFalse(tokens: Token[], parts: number[]): Set<number> {
  const claims = new Set<number>();
  tokens.forEach((token, i) => {
    if (BACK_WORDS.has(token.norm) && falseFrame(tokens, i)) {
      const before = new Set<number>();
      for (let j = 0; j < i; j++) if (tokens[j].sentence === token.sentence && parts[j] !== parts[i]) before.add(parts[j]);
      if (!before.size && i && tokens[i - 1].sentence !== token.sentence) {
        const previous = tokens[i - 1].sentence;
        for (let j = 0; j < i; j++) if (tokens[j].sentence === previous) before.add(parts[j]);
      }
      for (const part of before) claims.add(part);
      return;
    }
    if (!CLAIM_WORDS.has(token.norm) || i < 1 || tokens[i - 1].clause !== token.clause) return;
    const word = tokens[i - 1].norm;
    const negated = tokens
      .slice(Math.max(0, i - 4), i - 1)
      .some((t) => NEGATORS.has(t.norm) && t.clause === token.clause);
    if ((FALSE_WORDS.has(word) && !negated) || (TRUE_WORDS.has(word) && negated)) claims.add(parts[i]);
  });
  return claims;
}

function deniedWords(tokens: Token[], terms: Set<number>): [Set<number>, Map<number, [Token, Token[]]>] {
  const reached = new Set<number>();
  const denied = new Map<number, [Token, Token[]]>();
  let before: Token | null = null;
  let takingBack = false;
  let subject: Token[] = [];
  const parts = statements(tokens);
  const backward = new Map<number, number>();
  tokens.forEach((t, i) => {
    if (BACKWARD.has(t.norm)) backward.set(parts[i], i);
  });
  const rather = ratherThan(tokens);
  const claims = calledFalse(tokens, parts);
  tokens.forEach((token, i) => {
    const fresh = i > 0 && parts[i] !== parts[i - 1];
    if (fresh) subject = [];
    if (claims.has(parts[i])) reached.add(token.start);
    // "Cells cannot live without glucose" says they need it: "without" turns it back.
    if (fresh || token.norm === "without") takingBack = false;
    else if (takingBack) reached.add(token.start);
    takingBack = takingBack || NEGATORS.has(token.norm) || rather.has(token.start);
    if (before && before.sentence === token.sentence && (DENIALS.has(before.norm) || rather.has(before.start))) {
      denied.set(token.start, [token, (backward.get(parts[i]) ?? -1) > i ? [] : subject]);
    }
    if (terms.has(token.start)) subject = [...subject, token];
    if (!ARTICLES.has(token.norm)) before = token;
  });
  for (const start of denied.keys()) reached.add(start);
  return [reached, denied];
}

// A gap can swap the role: "make energy from glucose" does not mean "make glucose", and "the
// current, and voltage is the push" does not call the current the push.
const ADJACENT = new Set(["breathe in", "take in", "oxygen out", "make glucose", "build glucose", "current is"]);

/** Where `want` begins and ends inside `have`: in order, at most MISCONCEPTION_GAP words between. */
function starts(want: string[], have: string[]): [number, number][] {
  const found: [number, number][] = [];
  for (let first = 0; first < have.length; first++) {
    if (have[first] !== want[0]) continue;
    let at = first;
    let ok = true;
    for (const word of want.slice(1)) {
      const adjacent = ADJACENT.has(`${have[at]} ${word}`);
      const reach = Math.min(at + 2 + (adjacent ? 0 : MISCONCEPTION_GAP), have.length);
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

/** A word of the down direction right before have[first], articles aside, in its clause. */
function less(words: Token[], have: string[], first: number): boolean {
  let at = first - 1;
  while (at >= 0 && ARTICLES.has(words[at].norm)) at -= 1;
  return at >= 0 && words[at].clause === words[first].clause && DOWN.has(have[at]);
}

function numberOf(stem: string): number | undefined {
  return /^[0-9]{1,3}$/.test(stem) ? Number(stem) : NUMBERS.get(stem);
}

/** The word with each doubled letter written once: "upp" and "up", "biger" and "bigger". */
const single = (word: string): string => word.replace(/(.)\1+/gu, "$1");

const SINGLE_DIRECTIONS = new Map<string, string>();
for (const word of [...UP, ...DOWN].sort().reverse()) SINGLE_DIRECTIONS.set(single(word), word);

/**
 * Direction words read through a slip of spelling, so a misspelt reversal is still read: "more
 * resistanse makes the current incrase", "the curent goes upp". A key term stays the key term
 * it was read as.
 */
export function steered(tokens: Token[], graded: ConceptGrade[]): Token[] {
  const terms = new Set(graded.flatMap((g) => g.hits.map((h) => h.start)));
  return tokens.map((token) => {
    if (
      UP.has(token.stem) ||
      DOWN.has(token.stem) ||
      token.stop ||
      terms.has(token.start) ||
      cpLen(token.norm) < 3
    ) {
      return token;
    }
    const word =
      SINGLE_DIRECTIONS.get(single(token.norm)) ??
      TYPO_DIRECTIONS.find((w) => {
        const reason = classify(token.norm, w);
        return reason === "edit_distance" || reason === "phonetic_match";
      });
    return word ? { ...token, stem: word } : token;
  });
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

/**
 * Where the words start of each sentence part in which the learner says they do not know. A
 * contrast word ends the part: "I am not sure, but glucose goes in" says glucose goes in.
 */
export function unsureWords(tokens: Token[], text: string): Set<number> {
  const found = new Set<number>();
  const spans = sentenceSpans(text);
  for (const [sentence, words] of bySentence(tokens)) {
    if (text.slice(words.at(-1)!.end, spans[sentence][1]).includes("?")) {
      for (const token of words) found.add(token.start);
      continue;
    }
    const norms = words.map((t) => t.norm);
    const cuts = norms.flatMap((norm, i) => (CONTRAST.has(norm) ? [i] : []));
    for (const phrase of UNSURE.map((p) => p.split(" "))) {
      for (let i = 0; i + phrase.length <= norms.length; i++) {
        if (!phrase.every((word, k) => norms[i + k] === word)) continue;
        const start = Math.max(0, ...cuts.filter((cut) => cut <= i));
        const end = Math.min(words.length, ...cuts.filter((cut) => cut > i));
        for (const t of words.slice(start, end)) found.add(t.start);
      }
    }
  }
  return found;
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

// Only infer a reversal with the same subject and both distinct endpoints.
const OPPOSITE = new Map([["north", "south"], ["south", "north"], ["east", "west"], ["west", "east"]]);
const TRANSFORMS = new Set(
  "turns turn converts convert changes change transforms transform diubah berubah mengubah diolah mengolah".split(" "),
);
// What a transformation ends in: "turns water into ice", "diubah menjadi glukosa".
const INTO = new Set(["into", "menjadi", "jadi"]);
// Words a sentence turns on to name the two ends of a change.
const PIVOTS = new Set([...INTO, ..."from dari becomes become makes make to".split(" ")]);

// Words that block versus let something through: "valves prevent backflow" against "allow".
const BLOCKING = new Set(
  "prevent prevents prevented stop stops stopped block blocks blocked keep keeps kept hold holds held forbid forbids forbidden ban bans banned".split(
    " ",
  ),
);
const ALLOWING = new Set("allow allows allowed let lets permit permits permitted enable enables enabled".split(" "));
// Which way something goes: "carry blood away from the heart" against "bring it back".
const AWAY = new Set("away out outward outwards".split(" "));
const BACK = new Set("back toward towards inward inwards".split(" "));
const RISE = new Set("up upward upwards rise rises rising rose".split(" "));
const SINK = new Set("down downward downwards fall falls falling fell sink sinks sank sinking".split(" "));
// Verbs and comparisons whose opposite says the reverse: "a resistor reduces the current".
const PAIRS: [string, string][] = [
  ["increase increases increased raise raises raised boost boosts boosted", "decrease decreases decreased reduce reduces reduced lower lowers lowered"],
  ["push pushes pushed", "pull pulls pulled"],
  ["absorb absorbs absorbed", "release releases released reflect reflects reflected emit emits"],
  ["store stores stored", "release releases released"],
  ["help helps helped protect protects protected", "harm harms harmed hurt hurts damage damages"],
  ["encourage encourages encouraged", "discourage discourages discouraged"],
  ["attract attracts attracted", "repel repels repelled"],
  ["heat heats heated warm warms warmed", "cool cools cooled"],
  ["open opens opened", "close closes closed"],
  ["add adds added", "remove removes removed"],
  ["gain gains gained", "lose loses lost"],
  ["buy buys bought", "sell sells sold"],
  ["lend lends lent", "borrow borrows borrowed"],
  ["faster quicker", "slower"],
  ["stronger", "weaker"],
  ["bigger larger", "smaller"],
  ["cheaper", "dearer costlier expensive"],
  // Indonesian notes: "Klorofil menyerap cahaya" against "memantulkan cahaya".
  [
    "menyerap diserap mengambil diambil menerima diterima menyimpan disimpan",
    "memantulkan dipantulkan melepas dilepas melepaskan dilepaskan mengeluarkan dikeluarkan",
  ],
  ["membuat dibuat", "membuang dibuang"],
  [
    "naik menaikkan meningkat meningkatkan bertambah menambah menambahkan",
    "turun menurunkan menurun berkurang mengurangi",
  ],
  ["masuk memasukkan", "keluar"],
  ["membuka dibuka", "menutup ditutup"],
  ["mendorong didorong", "menarik ditarik"],
  ["memanaskan dipanaskan", "mendinginkan didinginkan"],
  ["membantu melindungi", "merusak merugikan"],
];
const OPPOSED: [Set<string>, Set<string>][] = (
  [
    [BLOCKING, ALLOWING],
    [AWAY, BACK],
    [RISE, SINK],
    ...PAIRS.map(([a, b]) => [new Set(a.split(" ")), new Set(b.split(" "))] as [Set<string>, Set<string>]),
  ] as [Set<string>, Set<string>][]
).flatMap(([mine, theirs]) => [
  [mine, theirs],
  [theirs, mine],
] as [Set<string>, Set<string>][]);
// "Up" and "down" give a direction only after a verb of motion: "the diaphragm moves down", not
// "enzymes speed up the breakdown" or "food breaks down".
const MOVES = new Set(
  "move moves moved moving go goes went going flow flows flowed travel travels travelled climb climbs climbed drift drifts drifted slide slides slid swim swims swam fly flies flew pass passes passed come comes came".split(
    " ",
  ),
);
// Words that state the same relation from the other side: "Black moves after White" is "White
// moves before Black".
const CONVERSES: [string, string][] = [
  ["before", "after"],
  ["above", "below"],
  ["over", "under"],
  ["more", "less"],
  ["earlier", "later"],
  ["first", "last"],
  ["older", "younger"],
  ["higher", "lower"],
  ["closer", "farther"],
  ["closer", "further"],
  ["nearer", "farther"],
  ["bigger", "smaller"],
  ["larger", "smaller"],
  ["heavier", "lighter"],
  ["faster", "slower"],
  ["stronger", "weaker"],
  ["taller", "shorter"],
  ["longer", "shorter"],
  ["hotter", "colder"],
  ["warmer", "cooler"],
  ["denser", "less"],
];
// Every word with an opposite, as stems: they are what changes, not what the sentence is about.
const OPPOSITES = new Set(OPPOSED.flatMap(([mine, theirs]) => [...mine, ...theirs].map((w) => stem(w))));
// Words of motion join a sentence as "from" and "to" do: "carry blood away from the heart".
const MOTION = new Set([...AWAY, ...BACK, ..."through across around along onto inside outside".split(" ")]);
// A note can open with when or where: "When you breathe in, the diaphragm moves down."
const LEADING = new Set("when if in during after before while because as on at once".split(" "));
// Where something goes: "from the lungs into the blood".
const TARGETS = new Set("into to toward towards onto".split(" "));

/** One sentence of a learner's notes, read for the checks below. */
interface Note {
  subject: string | null; // null when no word of it can stand for this sentence alone
  terms: Set<string>; // the idea's key terms, which also tie a sentence to it
  verb: string | null; // the first content word after the subject
  own: Set<string>;
  norms: Set<string>;
  denied: string | null; // what a negation in the note denies: "not allowed" -> "allowed"
  flow: [string, string] | null; // "from X into Y"
  than: [string, string] | null; // "longer than Y": the comparison and Y
}

/** The words of a sentence, with "up" and "down" kept only as directions of motion. */
function directionsOf(words: Token[]): Set<string> {
  return new Set(
    words
      .filter((t, i) => (t.norm !== "up" && t.norm !== "down") || (i > 0 && MOVES.has(words[i - 1].norm)))
      .map((t) => t.norm),
  );
}

/** The words after a leading clause: "When you breathe in, the diaphragm moves down". */
function mainOf(words: Token[]): Token[] {
  if (words.length && LEADING.has(words[0].norm) && words.at(-1)!.clause !== words[0].clause) {
    const rest = words.filter((t) => t.clause !== words[0].clause);
    return rest.length ? rest : words;
  }
  return words;
}

const firstContent = (words: Token[]): Token | null => contentTokens(words)[0] ?? null;

/** How many words mark a source at i: "from" is one, "out of" two, anything else none. */
function sourceAt(words: Token[], i: number): number {
  if (words[i].norm === "from") return 1;
  if (words[i].norm === "out" && words[i + 1]?.norm === "of") return 2;
  return 0;
}

/**
 * (X, Y) of "from X into Y" or "out of X into Y". With two sources, the one right before the
 * destination: "heat from the sun evaporates water from the ocean into the air".
 */
function flowOf(words: Token[]): [string, string] | null {
  for (let i = 0; i < words.length; i++) {
    const size = sourceAt(words, i);
    if (!size) continue;
    const rest = words.slice(i + size);
    const source = firstContent(rest);
    if (!source) return null;
    const after = rest.slice(rest.indexOf(source) + 1);
    const at = after.findIndex((t) => TARGETS.has(t.norm));
    if (at < 0) return null;
    if (after.slice(0, at).some((_, k) => sourceAt(after, k) > 0)) continue;
    const target = firstContent(after.slice(at + 1));
    if (!target || target.stem === source.stem) return null;
    return [source.stem, target.stem];
  }
  return null;
}

const COMPARATIVES = new Set(["more", "less", "fewer", "better", "worse"]);

/** (comparison, first thing, second thing) of "summer days are longer than winter days". */
function comparedOf(words: Token[]): [string, string, string] | null {
  const norms = words.map((t) => t.norm);
  const at = norms.indexOf("than");
  if (at <= 0) return null;
  const first = firstContent(words.slice(0, at));
  const second = firstContent(words.slice(at + 1));
  // The comparison is the nearest comparative before "than": "closer to the Sun than".
  const word =
    norms
      .slice(0, at)
      .reverse()
      .find((n) => COMPARATIVES.has(n) || (cpLen(n) > 4 && n.endsWith("er"))) ?? null;
  if (!first || !second || word === null) return null;
  return [word, first.stem, second.stem];
}

/**
 * The note's subject, the content words after it and how the sentence relates them. Only a key
 * term of the idea or a word no other note uses can be the subject ("water" in a water cycle
 * cannot), tried on the first two content words: "Root hairs" stands as "hairs".
 */
function noteOf(concept: ConceptNode, elsewhere: Set<string>): Note | null {
  const words = mainOf(tokenize(concept.plain_definition)).filter((t) => !ARTICLES.has(t.norm));
  const terms = new Set(concept.key_terms.flatMap((kt) => tokenize(kt.term).map((t) => t.stem)));
  if (words.length < 3) return null;
  const subject = contentTokens(words).slice(0, 2).find((t) => terms.has(t.stem) || !elsewhere.has(t.stem)) ?? null;
  const after = subject ? words.slice(words.indexOf(subject) + 1) : words;
  // "Not" or "never" deny the verb; "without a stamp" is a condition, not a denial.
  const denial = after.findIndex((t) => DENIALS.has(t.norm));
  const denied = denial >= 0 && subject ? firstContent(after.slice(denial + 1)) : null;
  const verb = firstContent(after);
  const compared = comparedOf(words);
  return {
    subject: subject ? subject.stem : null,
    terms,
    verb: verb && subject ? verb.stem : null,
    own: new Set(contentTokens(after).map((t) => t.stem)),
    norms: directionsOf(words),
    denied: denied ? denied.stem : null,
    flow: flowOf(words),
    than: compared && subject && compared[1] === subject.stem ? [compared[0], compared[2]] : null,
  };
}

const meets = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));

/**
 * Ideas of a learner's own notes said the other way round, in a sentence about the idea: another
 * idea's predicate ("Arteries bring blood back to the heart" when the veins do that), the opposite
 * verb or direction ("Valves allow ...", "A resistor increases the current"), the two sides of the
 * verb swapped ("Lenders pay interest to borrowers"), the ends of a movement swapped ("from the
 * blood into the lungs"), a comparison turned round, or a denial dropped ("Phones are allowed"
 * against "not allowed"). A synonym of its own verb ("The veins carry blood back") keeps a word
 * only its own note has, so it stays right; so does a passive sentence, which names the doer after
 * "by".
 */
export function notesSwapped(pack: StudyPack, sentences: Iterable<Token[]>): Set<string> {
  const stemsOf = new Map(pack.concepts.map((c) => [c.id, new Set(tokenize(c.plain_definition).map((t) => t.stem))]));
  const notes = new Map<string, Note>();
  for (const concept of pack.concepts) {
    const elsewhere = new Set<string>();
    for (const [id, stems] of stemsOf) if (id !== concept.id) for (const stem of stems) elsewhere.add(stem);
    const found = noteOf(concept, elsewhere);
    if (found) notes.set(concept.id, found);
  }
  const swapped = new Set<string>();
  for (const words of sentences) {
    if (words.some((t) => NEGATIONS.has(t.norm))) continue;
    const stems = words.map((t) => t.stem);
    const content = contentTokens(words).map((t) => t.stem);
    const passive = words.some((t) => t.norm === "by");
    const flow = flowOf(words);
    const compared = comparedOf(words);
    for (const [cid, note] of notes) {
      // The swapped ends of a movement, in a sentence about this idea: its subject, or a key term
      // other than the two ends when the note has no subject of its own ("In osmosis, water moves
      // from a dilute solution into a concentrated one").
      if (note.flow !== null && flow !== null && flow[0] === note.flow[1] && flow[1] === note.flow[0]) {
        const anchor = note.subject !== null ? new Set([note.subject]) : new Set([...note.terms].filter((t) => !note.flow!.includes(t)));
        if (stems.some((s) => anchor.has(s))) {
          swapped.add(cid);
          continue;
        }
      }
      if (note.subject === null || !stems.includes(note.subject)) continue;
      const after = words.slice(stems.indexOf(note.subject) + 1);
      if (note.denied !== null) {
        if (after.some((t) => t.stem === note.denied)) swapped.add(cid);
        continue;
      }
      const said = new Set(contentTokens(after).map((t) => t.stem));
      const saidNorms = directionsOf(after);
      // The sentence is about this subject when it opens its main clause: "The burner warms up
      // the air" is not about a note whose subject is "warm".
      const leads = (firstContent(mainOf(words)) ?? words[0]).stem === note.subject;
      const whole = new Set(words.map((t) => t.norm));
      const converse = CONVERSES.some(([a, b]) => (note.norms.has(a) && whole.has(b)) || (note.norms.has(b) && whole.has(a)));
      // Another note that mentions this subject too may be the one the sentence restates, with
      // its verb: "Fotosintesis membutuhkan cahaya matahari" takes nothing from "Klorofil
      // menyerap cahaya matahari".
      const borrowed =
        leads &&
        !passive &&
        [...notes].some(([oid, other]) => {
          if (oid === cid || other.denied !== null || stemsOf.get(oid)!.has(note.subject!)) return false;
          // "Rainwater runs off into rivers" is about water too.
          if ([...note.subject!].length >= 4 && (other.subject ?? "").includes(note.subject!)) return false;
          const theirs = [...said].filter((x) => other.own.has(x) && !note.own.has(x));
          const mine = [...said].some((x) => note.own.has(x) && !other.own.has(x));
          return theirs.length >= 2 && !mine && other.verb !== null && said.has(other.verb);
        });
      // An opposite verb says the reverse only about the same thing: "The membrane lets nutrients
      // in" is not the reverse of "keeps harmful substances out".
      const rest = [...note.own].filter((x) => x !== note.verb && !OPPOSITES.has(x));
      const sameThing = rest.filter((x) => said.has(x)).length >= Math.min(2, rest.length);
      const opposed =
        leads &&
        sameThing &&
        OPPOSED.some(([mine, theirs]) => meets(note.norms, mine) && meets(saidNorms, theirs) && !meets(saidNorms, mine));
      // The other side of the verb comes first, then the verb: "Lenders pay interest to borrowers"
      // against "Borrowers pay interest to lenders". A comparison has its own check: "Guidebooks
      // cost more than tickets" is right.
      const sides =
        !passive &&
        !converse &&
        compared === null &&
        content.length >= 3 &&
        note.own.has(content[0]) &&
        content[0] !== note.subject &&
        content[0] !== note.verb &&
        content[1] === note.verb &&
        content.slice(2).includes(note.subject);
      const turned =
        note.than !== null &&
        compared !== null &&
        compared[0] === note.than[0] &&
        compared[1] === note.than[1] &&
        compared[2] === note.subject;
      if (borrowed || opposed || sides || turned) swapped.add(cid);
    }
  }
  return swapped;
}

function notesReversed(definition: string, sentences: Iterable<Token[]>): boolean {
  const source = tokenize(definition);
  if (!source.length || source.some((t) => NEGATIONS.has(t.norm))) return false;
  const parts = source.map((t) => t.norm);
  const candidates = [...sentences].filter((s) => !s.some((t) => NEGATIONS.has(t.norm)));
  for (const [i, word] of parts.entries()) {
    if (!OPPOSITE.has(word) || parts[i + 1] !== "of") continue;
    const subject = contentTokens(source.slice(0, i));
    const reference = contentTokens(source.slice(i + 2));
    if (!subject.length || !reference.length) return false;
    for (const sentence of candidates) {
      for (const [j, token] of sentence.entries()) {
        if (token.norm !== OPPOSITE.get(word)) continue;
        if (sentence[j + 1]?.norm === "of") {
          const other = contentTokens(sentence.slice(j + 2));
          if (other[0]?.stem === reference[0].stem && sentence.some((t) => t.stem === subject.at(-1)!.stem)) return true;
        }
        if (sentence[j - 2]?.norm === "to" && sentence[j - 1]?.norm === "its") {
          const before = sentence.slice(0, j - 2).map((t) => t.stem);
          const ref = before.indexOf(reference[0].stem);
          if (ref >= 0 && before.slice(ref + 1).includes(subject.at(-1)!.stem)) return true;
        }
      }
    }
    return false;
  }

  const verb = parts.findIndex((word) => TRANSFORMS.has(word));
  if (verb < 0) return false;
  const pivot = parts.findIndex((word, i) => i > verb && INTO.has(word));
  if (pivot < 0) return false;
  let start = new Set(contentTokens(source.slice(verb + 1, pivot)).map((t) => t.stem));
  // "Karbon dioksida dan air diubah menjadi glukosa" names what changes before the verb.
  const passive = start.size === 0;
  if (passive) start = new Set(contentTokens(source.slice(0, verb)).map((t) => t.stem));
  const end = new Set(contentTokens(source.slice(pivot + 1)).map((t) => t.stem));
  // A sentence about such a change can open with either end: "glukosa diubah menjadi ...".
  const opens = new Set([parts[0]]);
  if (passive) {
    for (const s of start) if (!end.has(s)) opens.add(s);
    for (const s of end) if (!start.has(s)) opens.add(s);
  }
  for (const sentence of candidates) {
    if (!sentence.slice(0, 3).some((t) => opens.has(t.norm) || opens.has(t.stem))) continue;
    for (const [i, token] of sentence.entries()) {
      if (!PIVOTS.has(token.norm)) continue;
      let left = new Set(sentence.slice(0, i).map((t) => t.stem));
      let right = new Set(sentence.slice(i + 1).map((t) => t.stem));
      if (token.norm === "from" || token.norm === "dari") [left, right] = [right, left];
      const onlyLeft = [...left].filter((s) => !right.has(s));
      if (onlyLeft.some((s) => end.has(s) && !start.has(s)) &&
          [...right].some((s) => start.has(s) && !end.has(s)) &&
          !onlyLeft.some((s) => start.has(s) && !end.has(s))) return true;
    }
  }
  return false;
}

/**
 * Ideas the recall contradicts with one of the lesson's listed misconceptions.
 * A negation in or just before the misconception leaves it alone: "the president does not make
 * laws" is right. So does less of the subject of a misconception that says how something
 * changes: "less resistance makes the current faster" states the reverse. Only the word right
 * before the subject is read for that.
 */
export function misstated(pack: StudyPack, text: string, said: Token[], graded: ConceptGrade[]): Set<string> {
  // A misconception the learner calls false is not claimed: "Some say …, but that is wrong."
  const parts = statements(said);
  const claims = calledFalse(said, parts);
  const called = new Set(said.filter((_, i) => claims.has(parts[i])).map((t) => t.start));
  const tokens = steered(said, graded);
  const sentences = new Map<number, Token[]>();
  tokens.forEach((token, i) => {
    if (MAKE.has(token.stem) && i + 1 < tokens.length && SURE.has(tokens[i + 1].norm)) return;
    const list = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, list);
    list.push(token);
  });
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
  const swapped = pack.is_synthetic ? new Set<string>() : notesSwapped(pack, sentences.values());
  for (const concept of pack.concepts) {
    if (!pack.is_synthetic && (swapped.has(concept.id) || notesReversed(concept.plain_definition, sentences.values()))) {
      found.add(concept.id);
    }
    for (const phrase of concept.misconceptions ?? []) {
      const want = tokenize(phrase).map((t) => t.stem);
      const changes = want.some((word) => UP.has(word) || DOWN.has(word));
      if (
        want.length &&
        candidates.some(([words, have]) =>
          starts(want, have).some(
            ([first, last]) =>
              // A new condition starts a new statement: "arus lebih lambat, kalau hambatan naik"
              // does not say current slows resistance. "When resistance doubles, current
              // doubles" is still one claim.
              !words
                .slice(first + 1, last + 1)
                .some((t, k) => t.clause !== words[first + k].clause && CONDITIONS.has(t.norm)) &&
              !words.slice(first, last + 1).some((t) => CONTRAST.has(t.norm)) &&
              !negated(words, first, last) &&
              !words.slice(first, last + 1).some((t) => called.has(t.start)) &&
              !(changes && less(words, have, first)),
          ),
        )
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

/** The idea is stated with a negation: "No branch becomes too powerful". */
const negative = (concept: ConceptNode) => tokenize(concept.label).some((t) => NEGATIONS.has(t.norm));

/**
 * Content words, plus each "to" or "two" that is "too" by sound: after a linking verb and right before a
 * word that follows "too" in a key term ("no branch gets to powerful").
 */
function tooWords(pack: StudyPack, tokens: Token[], known: Set<string>): Token[] {
  const follows = new Set<string>();
  for (const concept of pack.concepts) {
    for (const keyTerm of concept.key_terms) {
      for (const { stems } of forms(keyTerm)) {
        stems.forEach((stem, i) => {
          if (stem === "too" && i < stems.length - 1) follows.add(stems[i + 1]);
        });
      }
    }
  }
  const too = (after: Token) => [...follows].some((w) => word(after.stem, w, null, known) !== null);
  const words: Token[] = [];
  tokens.forEach((token, i) => {
    if ((token.norm === "to" || token.norm === "two") && soundsLike(tokens, i, too) === "too") {
      // Use the same phonetic match for both spellings, keeping the learner's text.
      words.push({ ...token, stem: "to", stop: false });
    } else if (!token.stop) words.push(token);
  });
  return words;
}

export function grade(pack: StudyPack, text: string, tokens: Token[], mode: Mode): Grading {
  const known = new Set(lessonPieces(pack).flatMap((piece) => tokenize(piece).map((t) => t.stem)));
  const words = mode === "rigid" ? contentTokens(tokens) : tooWords(pack, tokens, known);
  const indonesian = new Set(tokens.filter((t) => INDONESIAN_GLUE.has(t.norm)).map((t) => t.sentence));
  const english = words.map((w) => {
    const found =
      mode === "marrow"
        ? translate(w.norm) ?? (indonesian.has(w.sentence) ? INDONESIAN_ONLY.get(w.norm) ?? null : null)
        : null;
    return found ? termKey(found) : null;
  });
  const foundBy = new Map<string, Hit[]>();
  for (const concept of pack.concepts) {
    for (const keyTerm of concept.key_terms) {
      foundBy.set(`${concept.id}\0${keyTerm.term}`, find(keyTerm, words, english, text, mode, known));
    }
  }
  // One misspelt word names one key term of an idea: "resistans" is resistance, not the
  // "resists" of "slows". A form two terms share, as in "V = I x R", counts for both.
  for (const concept of pack.concepts) {
    const spelled = new Map(
      concept.key_terms.map((kt): [string, [number, number][]] => [
        kt.term,
        foundBy
          .get(`${concept.id}\0${kt.term}`)!
          .filter((h) => h.form === kt.term)
          .map((h) => [h.start, h.end]),
      ]),
    );
    for (const kt of concept.key_terms) {
      const key = `${concept.id}\0${kt.term}`;
      foundBy.set(
        key,
        foundBy
          .get(key)!
          .filter(
            (h) =>
              h.form === kt.term ||
              h.reason === "exact" ||
              ![...spelled].some(
                ([other, spans]) => other !== kt.term && spans.some(([a, b]) => a < h.end && h.start < b),
              ),
          ),
      );
    }
  }
  // How many ideas use each key term: "current" belongs to most ideas of Ohm's law.
  const uses = new Map<string, number>();
  for (const concept of pack.concepts) {
    for (const keyTerm of concept.key_terms) uses.set(keyTerm.term, (uses.get(keyTerm.term) ?? 0) + 1);
  }
  const [reached, denied] = deniedWords(
    tokens,
    new Set([...foundBy.values()].flatMap((found) => found.map((h) => h.start))),
  );
  const clause = new Map(tokens.map((t) => [t.start, t.clause]));
  const sentenceOf = new Map(tokens.map((t) => [t.clause, t.sentence]));
  const following = new Map<number, number>();
  tokens.slice(1).forEach((b, i) => {
    if (tokens[i].sentence === b.sentence) following.set(tokens[i].end, b.start);
  });
  const saidNo = new Map<number, [string, Token[]][]>();
  for (const [token, subject] of denied.values()) {
    // "Not smaller, it is bigger" turns a direction round; reversedIdeas reads it.
    if (UP.has(token.stem) || DOWN.has(token.stem)) continue;
    const stems = saidNo.get(token.clause) ?? [];
    saidNo.set(token.clause, stems);
    stems.push([token.stem, subject]);
    const foundWord = translate(token.norm);
    if (foundWord) stems.push([termKey(foundWord), subject]);
  }
  const graded = pack.concepts.map((concept): ConceptGrade => {
    const hits: Hit[] = [];
    const covered: string[] = [];
    const missing: string[] = [];
    const own = new Set<string>();
    const numbers = new Set<string>();
    const byTerm = new Map<string, Hit[]>();
    // "No branch becomes too powerful" needs its negation; any other idea earns nothing from
    // what a negation takes back.
    const statedNegatively = negative(concept);
    const takenBack = statedNegatively ? new Set<number>() : reached;
    const named = new Map<number, Set<string>>(); // the idea's key terms in each clause, negated or not
    const termStarts = new Set<number>(); // where the idea's key terms start
    for (const keyTerm of concept.key_terms) {
      for (const form of forms(keyTerm)) {
        for (const stem of form.stems) own.add(stem);
        if (form.stems.every((word) => numberOf(word) !== undefined)) numbers.add(form.phrase);
      }
      const found = foundBy.get(`${concept.id}\0${keyTerm.term}`)!;
      for (const h of found) {
        const at = clause.get(h.start)!;
        named.set(at, (named.get(at) ?? new Set<string>()).add(keyTerm.term));
        termStarts.add(h.start);
      }
      byTerm.set(keyTerm.term, found.filter((h) => !takenBack.has(h.start)));
    }
    // A clause denies the idea when the denied word is a key term ("voltage is not the push"),
    // or a word of its label in a clause that names all its key terms: "glucose and oxygen do
    // not go in". "More resistance does not mean more current" is right. A denial whose
    // statement names only other ideas' key terms before it is about them: "Congress passes laws
    // and the president does not make them".
    const label = new Set(contentTokens(tokenize(concept.label)).map((t) => t.stem));
    const refused = new Set(
      [...saidNo]
        .filter(([at, stems]) => {
          if (statedNegatively) return false;
          const mine = (named.get(at)?.size ?? 0) === byTerm.size ? [...own, ...label] : [...own];
          return stems.some(
            ([s, subject]) =>
              (!subject.length || subject.some((t) => termStarts.has(t.start) || own.has(t.stem))) &&
              mine.some((o) => same(s, o)),
          );
        })
        .map(([at]) => at),
    );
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
    // Denied with nothing left to credit only where the whole idea was named: "glucose is never
    // split during glycolysis in the cytoplasm", not "the president, not Congress".
    const whole = [...refused].some((at) => named.has(at) && named.get(at)!.size === byTerm.size);
    // "Current is not a flow of charge" denies the idea even where "current" turns up in other
    // ideas' sentences. A clause with no denial still states it with a key term no other idea
    // uses, where it names two of its terms or corrects the denial in the same sentence:
    // "Resistance does not slow the current, it reduces it".
    const corrected = new Set([...refused].map((at) => sentenceOf.get(at)));
    const restated = hits.some(
      (h) =>
        !refused.has(clause.get(h.start)!) &&
        uses.get(h.keyTerm) === 1 &&
        ((named.get(clause.get(h.start)!)?.size ?? 0) >= Math.min(2, byTerm.size) ||
          corrected.has(h.sentence)),
    );
    return {
      concept,
      hits,
      covered,
      missing,
      denied:
        (hits.length > 0 || whole) &&
        (hits.every((h) => refused.has(clause.get(h.start)!)) || (whole && !restated)),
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
// Words that hold something steady: "while the voltage stays the same", "at constant voltage".
const HELD = new Set("same constant fixed steady unchanged tetap sama".split(" "));

/** A term held steady right where it is named: "the voltage stays the same". */
function held(words: Token[], at: number): boolean {
  return at >= 0 && words.slice(Math.max(0, at - 2), at + 4).some((t) => HELD.has(t.norm));
}

// A verb that repeats the move just named: "as resistance grows, so does current".
const ECHO = new Set(["does", "do", "did", "will"]);

/**
 * Each verb that repeats the last direction word of its sentence, read as that word and placed
 * after the thing it is about: "as resistance grows, so does the current" reads "… the current
 * grows", and "current does too" reads "current grows too".
 */
function echoed(tokens: Token[]): Token[] {
  const read = [...tokens];
  tokens.forEach((token, i) => {
    if (!ECHO.has(token.norm)) return;
    let way: string | null = null;
    for (let k = i - 1; k >= 0 && way === null; k--) {
      const t = tokens[k];
      if (t.sentence === token.sentence && (UP.has(t.stem) || DOWN.has(t.stem))) way = t.stem;
    }
    if (way === null) return;
    const after = tokens[i + 1];
    if (i > 0 && tokens[i - 1].norm === "so") {
      const subject = tokens.slice(i + 1).find((t) => !ARTICLES.has(t.norm));
      if (subject && subject.sentence === token.sentence) {
        read[i] = { ...token, stem: way, start: subject.end, end: subject.end };
      }
    } else if (after && after.sentence === token.sentence && (after.norm === "too" || after.norm === "also")) {
      read[i] = { ...token, stem: way };
    }
  });
  return read.sort((a, b) => a.start - b.start);
}

export function reversedIdeas(graded: ConceptGrade[], said: Token[]): Set<string> {
  const tokens = echoed(steered(said, graded));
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
            twoSides &&
            mentioned
              .get(sentence)!
              .some((h) => !own.has(h.keyTerm) && h.start < last && !held(words, index.get(h.start) ?? -1));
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
 * Credit only the key terms of an idea that meet in one sentence, the one holding the most.
 *
 * Terms pooled from different sentences do not state the idea: "The mitochondria store the
 * energy as glucose. ATP is a waste gas." names energy and ATP but never says ATP stores it.
 * A sentence that points back or adds to the one before goes on with it: "The mitochondria make
 * energy. It is stored as ATP." "The cell takes in glucose. Oxygen is also taken in."
 */
export function inOneSentence(grading: Grading, tokens: Token[]): Grading {
  const sentences = new Map<number, string[]>();
  for (const token of tokens) {
    const words = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, words);
    words.push(token.norm);
  }
  const goesOn = (words: string[]) => {
    // Pointing back happens before the first content word: "Then it is stored".
    const first = words.findIndex((word) => !STOPWORDS.has(word));
    const opening = first < 0 ? words : words.slice(0, first + 1);
    return (
      opening.some((word) => REFERS.has(word)) ||
      words.some((word) => ALSO.has(word)) ||
      words[words.length - 1] === "too"
    );
  };
  const linked = [...sentences]
    .filter(([, words]) => goesOn(words))
    .map(([s]) => s)
    .sort((a, b) => a - b);
  const concepts = grading.concepts.map((g) => {
    const terms = new Map<number, Set<string>>();
    for (const hit of g.hits) terms.set(hit.sentence, (terms.get(hit.sentence) ?? new Set<string>()).add(hit.keyTerm));
    const windows = [...[...terms.keys()].map((s) => [s]), ...linked.map((s) => [s - 1, s])];
    const held = windows.map((window) => new Set(window.flatMap((s) => [...(terms.get(s) ?? [])])));
    let most = -1;
    held.forEach((found, i) => {
      if (most < 0 || found.size > held[most].size) most = i;
    });
    const best = most < 0 ? [] : windows[most];
    const stated = most < 0 ? new Set<string>() : held[most];
    if (stated.size === g.covered.length) return g;
    return {
      ...g,
      hits: g.hits.filter((h) => best.includes(h.sentence)),
      covered: g.covered.filter((t) => stated.has(t)),
      missing: g.concept.key_terms.map((kt) => kt.term).filter((t) => !stated.has(t)),
    };
  });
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
/**
 * "copied" for a paste: nearly every run of words is the lesson's, or the lesson's runs come back
 * once padding is dropped. "close" for recall that keeps much of the lesson's wording.
 */
export function lessonWording(pack: StudyPack, allTokens: Token[], minTokens = 12): "copied" | "close" | null {
  const labels = new Set(pack.concepts.map((c) => tokenize(c.label).map((t) => t.norm).join(KEY_SEP)));
  const sentences = new Map<number, string[]>();
  for (const token of allTokens) {
    const norms = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, norms);
    norms.push(token.norm);
  }
  const tokens = allTokens.filter((t) => !labels.has(sentences.get(t.sentence)!.join(KEY_SEP)));
  if (tokens.length < minTokens) return null;
  const pieces = lessonPieces(pack).map((piece) => tokenize(piece).map((t) => t.norm));
  const known = new Set(pieces.flatMap(runs));
  const mine = shingles(tokens);
  const ratio = mine.length ? mine.filter((s) => known.has(s)).length / mine.length : null;
  if (ratio !== null && ratio >= PASTE_RATIO) return "copied";
  // Pasted text padded with junk or filler words, or cut into short pieces, still repeats the
  // lesson's runs once the words the lesson never uses are left out.
  const lesson = new Set(pieces.flat());
  const kept = tokens.map((t) => t.norm).filter((norm) => lesson.has(norm));
  const padded = runs(kept).filter((run) => known.has(run)).length >= COPY_RUNS;
  const source = new Set(runs(tokenize(pack.source_text).map((t) => t.norm)));
  const mineRuns = new Set(runs(kept));
  const covered = source.size ? [...source].filter((run) => mineRuns.has(run)).length / source.size : 0;
  if (padded && covered >= COVER_RATIO) return "copied";
  if ((padded && ratio !== null && ratio >= 0.5) || (ratio !== null && ratio >= COPY_RATIO)) return "close";
  return null;
}

// An introduction can hide a long list. A single vague sentence should not erase a real explanation.
const TOPIC_INTRO =
  /(?:(?:^| )(?:talked about|talks about|talk about|talking about|learned about|learnt about|read about|is about|was about|are about|were about|discussed|mention|mentioned|mentions|covered|covers|cover|studied|reviewed|includes|included|include|named|names|liked|likes|like|went over|goes over|go over|membahas|belajar tentang|mempelajari|menyebutkan)|['\u2019]s about)(?: the)?$/;
// After a topic introduction, "in" or "of" between two terms still only names them: "It covers
// glycolysis in the cytoplasm".
const TOPIC_GAPS = ["in", "of", "with", "inside", "within"];
// Filler between key terms says nothing: "maybe mitochondria do something with energy and ATP".
// It joins terms like a comma, but only in a sentence that hedges or stays vague on purpose.
const VAGUE_MARKS = new Set(
  "maybe perhaps probably possibly somehow somewhere something stuff whatever etc things thing mungkin sesuatu entah".split(
    " ",
  ),
);
// Words that say nothing at all: with them a place says nothing either, "does something in the
// cytoplasm".
const EMPTY_MARKS = new Set("somehow somewhere something stuff whatever things thing sesuatu".split(" "));
const PLACES = new Set("in on at into inside from to of di ke dari".split(" "));
const VAGUE = new Set([
  ...VAGUE_MARKS,
  ..."go goes went do does did show shows showed up come comes came happen happens happened with the a an and also some pergi muncul melakukan dengan dan ada".split(
    " ",
  ),
]);

function vague(gap: string, places = false): boolean {
  const found = gap.match(/[a-z]+/g) ?? [];
  return found.length > 0 && found.every((word) => VAGUE.has(word) || (places && PLACES.has(word)));
}

function namesOnly(text: string, spans: [number, number][]): boolean {
  // Overlapping hits from different ideas count once. Keep multiword terms together.
  const terms: [number, number][] = [];
  for (const [start, end] of [...spans].sort(([a], [b]) => a - b)) {
    const last = terms.at(-1);
    if (last && start < last[1]) last[1] = Math.max(end, last[1]);
    else terms.push([start, end]);
  }
  // A list can run across semicolons: "three branches; legislative; executive".
  const sentences: [number, number][] = [];
  for (const [left, right] of sentenceSpans(text)) {
    const last = sentences.at(-1);
    if (last && text[last[1] - 1] === ";") last[1] = right;
    else sentences.push([left, right]);
  }
  let onlyEmpty = true;
  for (const [left, right] of sentences) {
    const named = terms.filter(([a]) => left <= a && a < right);
    if (!named.length) continue;
    const prefix = text.slice(left, named[0][0]).trim().toLowerCase().replace(/\s+/g, " ");
    // "This lesson is all about …" introduces as "is about" does.
    const topic = TOPIC_INTRO.test(
      prefix
        .split(" ")
        .filter((w) => !PADDING.has(w))
        .join(" "),
    );
    let gaps = named.slice(1).map(([c], i) => text.slice(named[i][1], c).trim().toLowerCase());
    // A colon, semicolon or dash between terms joins them like a comma: "three branches:
    // legislative, executive, judicial".
    gaps = gaps.map((gap) => gap.replace(/\s*[:;\u2013\u2014-]\s*/g, ",").replace(/,+/g, ","));
    if (topic) gaps = gaps.filter(Boolean).map((gap) => gap.replace(/\bthe\b/g, "").trim());
    const joins = [",", "+", "and", ", and", ",and", "dan", ", dan", ...(topic ? TOPIC_GAPS : [])];
    const sentenceWords = text.slice(left, right).toLowerCase().match(/[a-z]+/g) ?? [];
    const hedged = sentenceWords.some((word) => VAGUE_MARKS.has(word));
    const empty = sentenceWords.some((word) => EMPTY_MARKS.has(word));
    if (gaps.some((gap) => !joins.includes(gap) && !(hedged && vague(gap, empty)))) {
      onlyEmpty = false;
      continue;
    }
    const tail = text
      .slice(named.at(-1)![1], right)
      .replace(/[.!?;\n]+$/, "")
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w && !PADDING.has(w))
      .join(" ")
      // The rest of a possessive term is still the term: "… and Ohm's law".
      .replace(/^['\u2019]s [a-z]+ ?/, "");
    // In a hedged sentence, filler before or after the terms says nothing either:
    // "maybe current and voltage come up somehow".
    const vagueTail = hedged && (!tail || vague(tail, empty));
    if (named.length >= 5 && (!tail || EMPTY_PREDICATES.has(tail) || vagueTail)) return true;
    if (topic && /^(?:(?:and|dan) [a-z]+|today|yesterday|in class|last week|in the lesson|hari ini|kemarin|di kelas)?$/.test(tail)) continue;
    // "The cytoplasm is important." names a term as "Glucose is important." does.
    const bare = prefix
      .split(" ")
      .filter((w) => w && !["a", "an", "the"].includes(w))
      .join(" ");
    if ((bare && !(hedged && vague(prefix, empty))) || (!EMPTY_PREDICATES.has(tail) && !vagueTail)) onlyEmpty = false;
  }
  return onlyEmpty;
}

// A learner who says they list words lists them: "The words I remember are ...", "Key words:".
const LIST_INTRO = new RegExp(
  "(?:^| )(?:(?:the|my|some) )?(?:(?:key|main|important) )?(?:words?|terms?|keywords?)" +
    "(?: that)?(?: (?:i|we))?(?: can)?(?: (?:remember|recall|know|learned|learnt))?" +
    "(?: are| is|:)$" +
    "|(?:^| )kata(?:-kata| kata)?(?: kunci(?:nya)?)?(?: yang (?:saya|aku) ingat)?(?: adalah|:)$",
);
// Words that only lead a sentence on from the one before: "Then slows resistance."
const LEADS_ON = new Set("then and next also lalu kemudian terus dan juga".split(" "));
// A run of terms this long with no small word or mark between them is a list.
const RUN_ON_WORDS = 10;

function sentenceWords(text: string, tokens: Token[]): [[number, number], Token[]][] {
  const spans = sentenceSpans(text);
  return [...bySentence(tokens)]
    .sort(([a], [b]) => a - b)
    .map(([s, words]): [[number, number], Token[]] => [spans[s], words]);
}

/** A small word that builds a sentence: not an article, a word that joins a list, or a word
 * that leads on from the sentence before. */
function grammar(words: Token[]): boolean {
  const start = words.length && LEADS_ON.has(words[0].norm) ? 1 : 0;
  return words.slice(start).some((t) => t.stop && !ARTICLES.has(t.norm) && !LIST_JOINS.has(t.norm));
}

/** One long sentence of key terms with no small word or mark between them: "flow charge push
 * current slows resistance voltage equals current times resistance more resistance less current". */
function runOn(text: string, tokens: Token[], spans: [number, number][]): boolean {
  for (const [[left, right], words] of sentenceWords(text, tokens)) {
    if (words.length < RUN_ON_WORDS || (text.slice(left, right).match(RELATION_MARKS) ?? []).length || grammar(words)) {
      continue;
    }
    // Commas that part statements ("DPR membuat undang-undang, presiden menjalankan ...") are not
    // a list's; commas that part single words are: "flow, charge, push, ...".
    const clauses = new Map<number, number>();
    for (const t of words) clauses.set(t.clause, (clauses.get(t.clause) ?? 0) + 1);
    if (2 * [...clauses.values()].filter((size) => size === 1).length < clauses.size - 1) continue;
    const named = words.filter((t) => spans.some(([a, b]) => a <= t.start && t.start < b)).length;
    if (5 * named >= 3 * words.length) return true;
  }
  return false;
}

/** The answer says it lists words, and no other sentence adds a small word that builds a
 * sentence: "The words I remember are flow charge push current. Then slows resistance.". */
function declaredList(text: string, tokens: Token[], spans: [number, number][]): boolean {
  let declared = false;
  for (const [[left, right], words] of sentenceWords(text, tokens)) {
    const named = [...new Set(spans.filter(([a]) => left <= a && a < right).map(([a]) => a))].sort((a, b) => a - b);
    if (!named.length) continue;
    const prefix = text.slice(left, named[0]).trim().toLowerCase().replace(/\s+/g, " ");
    const listed = words.filter((t) => t.start >= named[0]);
    if (named.length >= 2 && LIST_INTRO.test(prefix) && !grammar(listed)) declared = true;
    else if (grammar(words)) return false;
  }
  return declared;
}

// Joining words a dyslexic speller still writes: "wen the curent goes doun becuz ..." explains.
const GLUE = new Set([
  ...[...STOPWORDS].filter((w) => !ARTICLES.has(w)),
  ...CAUSAL_WORDS,
  ...UP,
  ...DOWN,
  ...MOTION,
  ...RELATION_WORDS,
]);
const SINGLE_GLUE = new Set([...GLUE].map(single));
// Common joining words read through a typo; a short fixed list, so "sure" is never "sube".
const TYPO_GLUE = (
  "because when then that this with from into what which where while there their they them " +
  "than also does have been were will would could should about after before over under through " +
  "down karena kalau jika yang dengan untuk dari akan juga lebih menjadi adalah ketika"
).split(" ");

/** A joining word with a slip of spelling: "upp", "wen", "doun", "becuz". */
function misspeltGlue(norm: string): boolean {
  if (cpLen(norm) < 3 || !/^\p{L}+$/u.test(norm) || GLUE.has(norm) || ARTICLES.has(norm)) return false;
  return (
    SINGLE_GLUE.has(single(norm)) ||
    TYPO_GLUE.some((word) => {
      const reason = classify(norm, word);
      return reason === "edit_distance" || reason === "phonetic_match";
    })
  );
}

function keywordList(text: string, tokens: Token[], words: Token[], spans: [number, number][]): boolean {
  if (!tokens.length) return false;
  if (runOn(text, tokens, spans) || declaredList(text, tokens, spans)) return true;
  // Joining words and relation marks in everything written: "Notes:" does not explain a list.
  const marks = text.match(RELATION_MARKS) ?? [];
  // Direction words state a relationship too: "resistance goes up, current goes down".
  // So do cause-and-effect verbs, in any language: "makes the laws", "DPR membuat".
  const glue = tokens.filter(
    (t) =>
      (t.stop && !ARTICLES.has(t.norm)) ||
      UP.has(t.stem) ||
      DOWN.has(t.stem) ||
      MOTION.has(t.norm) ||
      CAUSAL_WORDS.has(t.norm) ||
      CAUSAL_WORDS.has(translate(t.norm) ?? "") ||
      RELATION_WORDS.has(t.norm) ||
      (!spans.some(([a, b]) => a <= t.start && t.start < b) && misspeltGlue(t.norm)),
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
  return listing || repeating || joined || namesOnly(text, spans);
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
  // A copy earns nothing: the report blanks every idea it names. Recall that keeps much of the
  // lesson's wording is capped like a list.
  const wording = lessonWording(pack, tokens);
  if (wording === "copied") flags.push("copied_from_lesson");
  else if (wording === "close") {
    flags.push("close_to_lesson_wording");
    cap = Math.min(cap, KEYWORD_LIST_CAP);
  }
  // Text with no key term in it is not a list of key words; it already scores 0.
  if (spans.length && keywordList(text, tokens, words, spans)) {
    flags.push("keyword_list_without_explanation");
    cap = Math.min(cap, KEYWORD_LIST_CAP);
  }
  return { flags, cap };
}
