// Mirror of backend/app/study/service.py: turn pasted notes into a StudyPack answer key,
// deterministically. One concept per chosen sentence; its key terms are the sentence's most
// distinctive words (frequent in the notes, but not in every sentence).

import type { CausalLink, ConceptNode, StudyPack } from "@/lib/api/types";
import {
  type Token,
  contentTokens,
  cpHead,
  cpLen,
  pyIsSpace,
  pySplit,
  pyStrip,
  sentenceSpans,
  stem,
  termKey,
  tokenize,
  translate,
} from "./normalize";
import { CAUSAL_WORDS } from "./semantic";

const MAX_NOTES = 8000;
// The longest paste the API takes. A file is cut here too, before any work on its words.
const MAX_RAW_NOTES = 20_000;
const MAX_CONCEPTS = 5;
// Key terms are at most 60 characters; two side-by-side words of 29 still fit.
const MAX_TERM_WORD = 29;
const MIN_CONCEPTS = 2;
const TERMS_PER_CONCEPT = 2;
// A line this long that goes on in lowercase was cut at the page edge, as in text from a PDF.
const WRAP_WIDTH = 50;
export const BLANK = "[blank]";
// Everyday words that make weak key terms even though they are not function words, and words
// for any lesson's parts and steps, which name no idea of their own: the "process" in "a process
// called transpiration", the "product" in "by-product" (English, Indonesian, Spanish).
const WEAK_WORDS = new Set(
  `across always another around away back became become becomes becoming best better big came
  come comes day days different done each even every example first found give given gives going
  good great help helps high important keep keeps know known large later less little long look
  made main make makes many means more most much need needs new next now number often old one
  other others part parts people place put said see seen several show shows side small something
  sometimes start still take takes think three time times today together turn turns two up use
  used uses using want ways within without work works year years
  amount amounts area areas basic form forms formed forming kind kinds land material materials
  molecule molecules process processes product products result results stage stages step steps
  substance substances type types
  almost especially finally mainly mostly nearly partly quickly slowly usually
  bagian bahan bentuk berbentuk biasanya cara daratan hal hasil jenis jumlah langkah macam
  membentuk molekul proses sebagian tahap tahapan terbentuk terutama zat
  cantidad etapa etapas forma formas molecula moleculas paso pasos proceso procesos producto
  productos resultado resultados sustancia tipo tipos`.split(/\s+/),
);
// Words a noun comes after (English, Indonesian, Spanish). Not "to": in notes it is mostly
// followed by a verb ("to move").
const NOUN_CUES = new Set(
  `a an the this that these those of in into on onto at by for from with without and or as own
  their its our your my his her some many much more most few several each every all any both no
  than about between through under over within called
  di ke dari pada dalam dengan oleh tentang antara melalui tanpa dan atau serta adalah ialah
  yaitu merupakan menjadi sebagai sebuah seorang suatu setiap semua beberapa disebut
  el la los las un una unos unas de del al en con por sin y o llamado llamada`.split(/\s+/),
);
// A word right before one of these acts on it, so it is a verb: "spends it", "drives the current".
const OBJECT_STARTS = new Set("the a an this these those its their it them itself themselves".split(" "));
const LIST_MARK = /^[-*•·‣◦–—] /;
// Python's str.splitlines() boundaries; "\r\n" leaves an empty line, which is skipped.
const LINE_BREAK = /[\n\v\f\r\x1c-\x1e\x85\u2028\u2029]/;
// Python's str.isdigit() on a folded word: decimal digits plus digit-type numbers NFKD keeps.
const DIGITS =
  /^[\p{Nd}\u1369-\u1371\u19da\u24f5-\u24fd\u24ff\u2776-\u277e\u2780-\u2788\u278a-\u2792\u{10a40}-\u{10a43}\u{10e60}-\u{10e68}\u{11052}-\u{1105a}]+$/u;

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function short(text: string, limit: number): string {
  if (cpLen(text) <= limit) return text;
  const head = cpHead(text, limit - 1);
  const space = head.lastIndexOf(" ");
  return `${space === -1 ? head : head.slice(0, space)}…`;
}

/** Python's str comparison: by code point, not by UTF-16 unit. */
function byCodePoint(a: string, b: string): number {
  const x = Array.from(a, (c) => c.codePointAt(0)!);
  const y = Array.from(b, (c) => c.codePointAt(0)!);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}

/** Python `s[:n]`, without first turning a long string into an array of characters. */
function head(s: string, n: number): string {
  let i = 0;
  for (let count = 0; count < n && i < s.length; count++) i += s.codePointAt(i)! > 0xffff ? 2 : 1;
  return s.slice(0, i);
}

/**
 * [key, display] for noun-like words and for word pairs written side by side ("carbon dioxide").
 *
 * shortcut: "noun-like" means first word, right after an article or preposition ("called"
 * too), or after a comma that continues a list of nouns; never a word right before "the" or
 * "it". No part-of-speech model; good enough to keep verbs such as "captures" or "spends it"
 * out of answer keys.
 */
function candidates(sentence: string): [string, string][] {
  const tokens = tokenize(sentence);
  const fits = (token: Token) => {
    const size = cpLen(token.norm);
    // Two or three letters only when written as an acronym or a formula: ATP, pH, CO2.
    const short = size >= 2 && size <= 3 && (/[0-9]/.test(token.norm) || /[A-Z]/.test(token.surface.slice(1)));
    return (
      !token.stop &&
      ((size >= 4 && size <= MAX_TERM_WORD) || short) &&
      !DIGITS.test(token.norm) &&
      !WEAK_WORDS.has(token.norm) &&
      !WEAK_WORDS.has(token.stem)
    );
  };
  const nounLike: boolean[] = [];
  tokens.forEach((token, i) => {
    const gap = i ? sentence.slice(tokens[i - 1].end, token.start) : "";
    const cue = i ? tokens[i - 1].norm : "";
    nounLike.push(
      i === 0 ||
        // "That" right after a noun starts a verb: "cells that contain chlorophyll".
        (NOUN_CUES.has(cue) && !(cue === "that" && i >= 2 && nounLike[i - 2])) ||
        [":", ";", "("].some((m) => gap.includes(m)) ||
        // After a comma only in a list of nouns: not in "to move, grow, and repair".
        (gap.includes(",") && nounLike[i - 1]),
    );
  });
  const found: [string, string][] = [];
  tokens.forEach((token, i) => {
    const after = tokens[i + 1];
    const joined = after !== undefined && pyIsSpace(sentence.slice(token.end, after.start));
    if (!(fits(token) && nounLike[i]) || (joined && OBJECT_STARTS.has(after.norm))) return;
    found.push([token.stem, token.norm]);
    if (joined && fits(after)) found.push([`${token.stem} ${after.stem}`, `${token.norm} ${after.norm}`]);
  });
  return found;
}

/** Spaces tidied, one note per line; a paragraph wrapped at the page edge joins back up. */
function lines(rawText: string): string {
  const parts: string[] = [];
  for (const row of rawText.split(LINE_BREAK)) {
    const line = pySplit(row).join(" ");
    if (!line) continue;
    if (parts.length) {
      const wrapped = cpLen(parts[parts.length - 1]) >= WRAP_WIDTH && /^[a-z]/.test(line);
      parts.push(wrapped ? " " : "\n");
    }
    parts.push(line);
  }
  return parts.join("");
}

/** The tokens each blank hides: key-term words, words side by side sharing one blank. */
function blanks(sentence: string, tokens: Token[], hidden: { has(word: string): boolean }): number[][] {
  const found: number[][] = [];
  for (const [i, token] of tokens.entries()) {
    if (!hidden.has(token.stem)) continue;
    const last = found.at(-1);
    if (last && pyIsSpace(sentence.slice(tokens[last[last.length - 1]].end, token.start))) last.push(i);
    else found.push([i]);
  }
  return found;
}

/** The sentence with each key-term word shown as a blank; words side by side share one. */
function gapped(sentence: string, keys: string[]): [string, string[]] {
  const tokens = tokenize(sentence);
  let out = "";
  const letters: string[] = [];
  let end = 0;
  for (const blank of blanks(sentence, tokens, new Set(keys.flatMap((key) => pySplit(key))))) {
    out += sentence.slice(end, tokens[blank[0]].start) + BLANK;
    letters.push(cpHead(tokens[blank[0]].norm, 1));
    end = tokens[blank[blank.length - 1]].end;
  }
  return [out + sentence.slice(end), letters];
}

/**
 * Each blank of a fill-in question from notes: the word before it and the word after it (null at
 * either end of the sentence), and the key terms it hides.
 */
export function fillInBlanks(concept: ConceptNode): [string | null, string | null, string[]][] {
  const sentence = concept.plain_definition;
  const tokens = tokenize(sentence);
  const hidden = new Map<string, string>();
  for (const kt of concept.key_terms) for (const word of pySplit(kt.term)) hidden.set(stem(word), kt.term);
  return blanks(sentence, tokens, hidden).map((blank) => {
    const first = blank[0];
    const last = blank[blank.length - 1];
    return [
      first ? tokens[first - 1].norm : null,
      last + 1 < tokens.length ? tokens[last + 1].norm : null,
      [...new Set(blank.map((i) => hidden.get(tokens[i].stem)!))],
    ];
  });
}

/** A hint for a fill-in question that leaves the answer to the learner. */
function clue(letters: string[]): string {
  const quoted = letters.map((letter) => `“${letter}”`);
  if (quoted.length === 1) return `The missing word starts with ${quoted[0]}.`;
  return `The missing words start with ${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}.`;
}

/** A cause-and-effect word, read the way the grader reads one: "because", "karena". */
const causal = (tokens: Token[]) =>
  tokens.some(
    (t) => CAUSAL_WORDS.has(t.norm) || CAUSAL_WORDS.has(t.stem) || CAUSAL_WORDS.has(translate(t.norm) ?? ""),
  );

/** Throws Error(detail) when the notes are too short, like the API's 422 not_enough_notes. */
export function extractStudyPack(
  title: string,
  rawText: string,
  subject?: string,
): { pack: StudyPack; warnings: string[] } {
  const warnings: string[] = [];
  const cut = head(rawText, MAX_RAW_NOTES);
  let text = lines(cut);
  if (cpLen(text) > MAX_NOTES || pyStrip(rawText.slice(cut.length))) {
    text = cpHead(text, MAX_NOTES);
    warnings.push("Only the first 8,000 characters were used.");
  }
  const sentences = sentenceSpans(text)
    .map(([s, e]) => pyStrip(text.slice(s, e)).replace(LIST_MARK, ""))
    .filter((s) => contentTokens(tokenize(s)).length >= 3);
  const perSentence = sentences.map(candidates);

  const count = new Map<string, number>();
  const spread = new Map<string, number>();
  const display = new Map<string, string>();
  for (const found of perSentence) {
    for (const [key, shown] of found) {
      count.set(key, (count.get(key) ?? 0) + 1);
      if (!display.has(key)) display.set(key, shown);
    }
    for (const key of new Set(found.map(([key]) => key))) spread.set(key, (spread.get(key) ?? 0) + 1);
  }
  // A word pair only counts as a term when its words never appear apart ("carbon dioxide").
  for (const key of [...count.keys()].filter((k) => k.includes(" "))) {
    const own = count.get(key)!;
    if (own < 2 || pySplit(key).some((part) => (count.get(part) ?? own) > own)) count.delete(key);
  }

  const weights = new Map<string, number>();
  const weight = (key: string) => {
    let w = weights.get(key);
    if (w === undefined) {
      w = count.get(key)! * log(sentences.length / spread.get(key)!) + cpLen(display.get(key)!) / 10;
      weights.set(key, w);
    }
    return w;
  };

  const chosen: [number, string[]][] = [];
  const used = new Set<string>();
  for (let round = 0; round < MAX_CONCEPTS; round++) {
    let best: [number, number, string[]] | null = null;
    for (let index = 0; index < perSentence.length; index++) {
      if (chosen.some(([i]) => i === index)) continue;
      const fresh = new Set(
        perSentence[index]
          .map(([k]) => k)
          .filter((k) => count.has(k) && pySplit(k).every((part) => !used.has(part))),
      );
      const keys = [...fresh].sort((a, b) =>
        weight(a) !== weight(b) ? weight(b) - weight(a) : byCodePoint(a, b),
      );
      const top: string[] = [];
      for (const key of keys) {
        if (
          !pySplit(key).some((part) => top.includes(part)) &&
          !top.some((t) => pySplit(t).includes(key))
        ) {
          top.push(key);
        }
        if (top.length === TERMS_PER_CONCEPT) break;
      }
      const score = top.reduce((sum, k) => sum + weight(k), 0);
      if (top.length && (best === null || score > best[0])) best = [score, index, top];
    }
    if (best === null) break;
    const [, index, top] = best;
    chosen.push([index, top]);
    for (const key of top) {
      used.add(key);
      for (const part of pySplit(key)) used.add(part);
    }
  }
  if (chosen.length < MIN_CONCEPTS) {
    throw new Error(
      "These notes are too short to build a check. Paste at least three full sentences " +
        "about the lesson, or pick a sample lesson.",
    );
  }
  if (chosen.length < 3) {
    warnings.push(`Only ${chosen.length} key ideas were found. Add more notes for a fuller check.`);
  }

  const concepts: ConceptNode[] = [];
  for (const [index, keys] of [...chosen].sort((a, b) => a[0] - b[0])) {
    const sentence = sentences[index];
    const terms = keys.map((k) => display.get(k)!);
    let conceptId = slug(terms[0]).slice(0, 56) || "idea";
    if (concepts.some((c) => c.id === conceptId)) conceptId = `${conceptId}-${index}`;
    const [cloze, letters] = gapped(sentence, keys);
    concepts.push({
      id: conceptId,
      label: short(sentence.replace(/[.!?;]+$/, ""), 100),
      plain_definition: short(sentence, 300),
      weight: 2,
      key_terms: terms.map((term) => ({ term, aliases: [] })),
      micro_check: {
        // Asks for the key terms without giving them away, and so does the hint.
        prompt: `What is missing here? Answer in your own words: “${short(cloze, 240)}”`,
        plain_hint: clue(letters),
      },
    });
  }

  const links: CausalLink[] = [];
  for (const sentence of sentences) {
    const tokens = tokenize(sentence);
    if (!causal(tokens)) continue;
    const stems = contentTokens(tokens).map((t) => t.stem);
    const present = new Set([...stems, ...stems.slice(1).map((b, i) => stems[i] + b)]);
    const inside = concepts.filter((c) => c.key_terms.some((kt) => present.has(termKey(kt.term))));
    if (inside.length >= 2 && links.length < 3) {
      const [cause, effect] = inside;
      if (!links.some((x) => x.cause_concept_id === cause.id && x.effect_concept_id === effect.id)) {
        links.push({
          id: `${cause.id}-to-${effect.id}`.slice(0, 64).replace(/^-+|-+$/g, ""),
          cause_concept_id: cause.id,
          effect_concept_id: effect.id,
          connectors: [],
          description: short(sentence, 300),
        });
      }
    }
  }

  const digest = sha256Hex(text).slice(0, 8);
  const pack: StudyPack = {
    id: `notes-${slug(title).slice(0, 40)}-${digest}`.split("--").join("-"),
    title: cpHead(pyStrip(title), 120) || "My notes",
    subject: cpHead(pyStrip(subject || "My notes"), 60) || "My notes",
    reading_level: "Learner notes",
    source_text: text,
    concepts,
    causal_links: links,
    is_synthetic: false,
  };
  return { pack, warnings };
}

// ---- Exact arithmetic helpers -------------------------------------------------------------

// Double-double primitives (Dekker / Knuth): a value is hi + lo with |lo| <= ulp(hi) / 2.
type DD = [number, number];
const twoSum = (a: number, b: number): DD => {
  const s = a + b;
  const v = s - a;
  return [s, a - (s - v) + (b - v)];
};
const quickTwoSum = (a: number, b: number): DD => {
  const s = a + b;
  return [s, b - (s - a)];
};
const split = (a: number): DD => {
  const t = 134217729 * a;
  const hi = t - (t - a);
  return [hi, a - hi];
};
const twoProd = (a: number, b: number): DD => {
  const p = a * b;
  const [ah, al] = split(a);
  const [bh, bl] = split(b);
  return [p, ah * bh - p + ah * bl + al * bh + al * bl];
};
const ddAdd = ([ah, al]: DD, [bh, bl]: DD): DD => {
  const [s, e] = twoSum(ah, bh);
  const [t, f] = twoSum(al, bl);
  const [s2, e2] = quickTwoSum(s, e + t);
  return quickTwoSum(s2, e2 + f);
};
const ddMul = ([ah, al]: DD, [bh, bl]: DD): DD => {
  const [p, e] = twoProd(ah, bh);
  return quickTwoSum(p, e + ah * bl + al * bh);
};
const ddRecip = (n: number): DD => {
  const hi = 1 / n;
  const [p, e] = twoProd(hi, n);
  return [hi, (1 - p - e) / n];
};
const LN2: DD = [0.6931471805599453, 2.3190468138462996e-17];

/**
 * Natural log, correctly rounded from double-double precision. Python's math.log is correctly
 * rounded on these ratios; V8's Math.log is one unit off for about 7% of them (Math.log(3) ends
 * in ...096, Python's in ...098), which would break weight ties differently.
 */
export function log(x: number): number {
  let k = 0;
  while (x > Math.SQRT2) {
    x /= 2;
    k++;
  }
  while (x < Math.SQRT1_2) {
    x *= 2;
    k--;
  }
  // ln x = 2 atanh(u), u = (x - 1) / (x + 1); x - 1 is exact for x in [0.5, 2].
  const den = twoSum(x, 1);
  const uh = (x - 1) / den[0];
  const [ph, pl] = twoProd(uh, den[0]);
  const u: DD = quickTwoSum(uh, (x - 1 - ph - pl - uh * den[1]) / den[0]);
  const u2 = ddMul(u, u);
  let series = ddRecip(45);
  for (let n = 43; n >= 1; n -= 2) series = ddAdd(ddRecip(n), ddMul(u2, series));
  const lnx = ddMul(u, series);
  const [kh, kl] = twoProd(k, LN2[0]);
  return ddAdd([2 * lnx[0], 2 * lnx[1]], quickTwoSum(kh, kl + k * LN2[1]))[0];
}

const SHA_K = Uint32Array.from(
  "428a2f98 71374491 b5c0fbcf e9b5dba5 3956c25b 59f111f1 923f82a4 ab1c5ed5 d807aa98 12835b01 243185be 550c7dc3 72be5d74 80deb1fe 9bdc06a7 c19bf174 e49b69c1 efbe4786 0fc19dc6 240ca1cc 2de92c6f 4a7484aa 5cb0a9dc 76f988da 983e5152 a831c66d b00327c8 bf597fc7 c6e00bf3 d5a79147 06ca6351 14292967 27b70a85 2e1b2138 4d2c6dfc 53380d13 650a7354 766a0abb 81c2c92e 92722c85 a2bfe8a1 a81a664b c24b8b70 c76c51a3 d192e819 d6990624 f40e3585 106aa070 19a4c116 1e376c08 2748774c 34b0bcb5 391c0cb3 4ed8aa4a 5b9cca4f 682e6ff3 748f82ee 78a5636f 84c87814 8cc70208 90befffa a4506ceb bef9a3f7 c67178f2"
    .split(" ")
    .map((h) => parseInt(h, 16)),
);

/** SHA-256 of the UTF-8 text, hex. Synchronous, unlike crypto.subtle. */
export function sha256Hex(text: string): string {
  const data = new TextEncoder().encode(text);
  const blocks = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  blocks.set(data);
  blocks[data.length] = 0x80;
  const view = new DataView(blocks.buffer);
  view.setUint32(blocks.length - 8, Math.floor(data.length / 0x20000000));
  view.setUint32(blocks.length - 4, (data.length * 8) >>> 0);
  const h = Uint32Array.of(
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  );
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < blocks.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15];
      const b = w[i - 2];
      w[i] =
        (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + w[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10)) + w[i - 16];
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += hh;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, "0")).join("");
}
