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
const ARTICLES = new Set(
  "a an the this these those my your our their his her its some any si sang para el la los las un una unos unas su sus".split(
    " ",
  ),
);
// Lowest common multiple of 1..6, the most key terms a concept can have.
const TERM_LCM = 60;
const COPY_RATIO = 0.8;
// Four-word runs shared with the lesson that mark a paste, even padded or cut into pieces.
const COPY_RUNS = 25;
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

function match(
  window: Token[],
  english: (string | null)[],
  stems: string[],
  joined: string,
  mode: Mode,
): Reason | null {
  if (window.length === stems.length) {
    if (mode === "rigid") return window.every((w, i) => w.stem === stems[i]) ? "exact" : null;
    // Word by word, so a two-word term needs both words: "powerful" alone is not "too powerful".
    const reasons = window.map((w, i) => classify(w.stem, stems[i], english[i]));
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
        const reason = match(window, english.slice(i, i + width), stems, joined, mode);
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

export function grade(pack: StudyPack, text: string, tokens: Token[], mode: Mode): Grading {
  const words = contentTokens(tokens);
  const english = words.map((w) => {
    const found = mode === "marrow" ? translate(w.norm) : null;
    return found ? termKey(found) : null;
  });
  const graded = pack.concepts.map((concept): ConceptGrade => {
    const hits: Hit[] = [];
    const covered: string[] = [];
    const missing: string[] = [];
    for (const keyTerm of concept.key_terms) {
      const found = find(keyTerm, words, english, text, mode);
      hits.push(...found);
      (found.length ? covered : missing).push(keyTerm.term);
    }
    hits.sort((a, b) => a.start - b.start);
    return { concept, hits, covered, missing };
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
  const pieces = [
    pack.title,
    pack.source_text,
    ...pack.concepts.flatMap((c) => [
      c.label,
      c.plain_definition,
      c.micro_check.prompt,
      c.micro_check.plain_hint,
    ]),
  ];
  const known = new Set(pieces.flatMap((piece) => runs(tokenize(piece).map((t) => t.norm))));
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
  const glue = tokens.filter((t) => t.stop && !ARTICLES.has(t.norm)).length + marks;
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
  if (keywordList(text, tokens, words)) {
    flags.push("keyword_list_without_explanation");
    cap = Math.min(cap, KEYWORD_LIST_CAP);
  }
  return { flags, cap };
}
