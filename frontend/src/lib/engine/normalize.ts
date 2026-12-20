// Mirror of backend/app/normalize/ (tokenizer, editdist, phonetic, bilingual, compare).
// Every rule must give the same tokens, keys and match reasons as the Python code. Lengths and
// indexes count code points like Python strings; token offsets stay UTF-16 for slicing in JS.

export type Reason =
  | "exact"
  | "ocr_noise_fix"
  | "bilingual_codeswitch"
  | "phonetic_match"
  | "edit_distance";

export interface Token {
  surface: string; // exactly as the learner wrote it
  norm: string; // lowercase, accents removed
  stem: string; // norm without a plural ending
  start: number;
  end: number;
  sentence: number;
  stop: boolean; // function word: never matched against key terms
  clause: number; // numbered across the whole text, like sentence
}

// Python's `[^\W_]` is exactly Unicode letters and numbers (checked over every code point).
const WORD = /(?:[\p{L}\p{N}][\u0300-\u036f]*|\|)+/gu;
const SENTENCE = /[^.!?;\n]+[.!?;\n]*/gu;
// A clause ends at a sentence end, a comma or a colon: "with no change, so ..." starts a new one.
const CLAUSE = /[^.!?;:,\n]+[.!?;:,\n]*/gu;

const words = (text: string) => text.split(/\s+/).filter(Boolean);
export const INDONESIAN = new Set(
  words(`
    ada adalah agar aku akan atau bahwa begitu bisa bukan dalam dan deh dengan dgn di dia gak
    gitu ia ini itu jadi jika juga kalau kami karena kemudian ke kita kok lagi lalu maka mereka
    nggak nya oleh pada para saja sama saya seperti sebagai sehingga si sih sudah supaya tapi
    terus tetapi tidak untuk utk ya yang yg
  `),
);
export const STOPWORDS = new Set([
  ...INDONESIAN,
  // English and Spanish: copied verbatim from tokenizer.py.
  ...words(`
    a about above after again against all also am an and any are as at be because been before
    being below between both but by call called can could did do does doing during etc for from
    further get gets got had has have having he her here hers herself him himself his how if in
    into is it its itself just kind let like lot lots me might mine must my myself no nor not of
    off on once only or our ours ourselves out over own really s same she should so some sort
    such t tell than that the their theirs them themselves then there these they thing things
    this those through to under until very was way we well were what when where which while who
    whom why will with would you your yours yourself yourselves
    al como con cuando de del e el en entonces era es esa ese eso esta este esto estas estos hay
    la las le les lo los mas muy o para pero por porque que se si sin son su sus tambien u un una
    unas unos y ya
    contra cual cuales desde donde durante entre eran estar fue fueron hasta mientras ningun
    ninguna ninguno puede pueden quien quienes ser sobre tiene tienen
  `),
]);

// Python's str.isspace() set: JS \s lacks \x1c-\x1f and \x85 but adds \ufeff.
const isPySpace = (c: number) =>
  (c >= 0x09 && c <= 0x0d) ||
  (c >= 0x1c && c <= 0x20) ||
  c === 0x85 ||
  c === 0xa0 ||
  c === 0x1680 ||
  (c >= 0x2000 && c <= 0x200a) ||
  c === 0x2028 ||
  c === 0x2029 ||
  c === 0x202f ||
  c === 0x205f ||
  c === 0x3000;
const PY_SPACE_RUN =
  /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;

/** Python `s.strip()` (or lstrip() with right = false). */
export function pyStrip(s: string, right = true): string {
  let i = 0;
  let j = s.length;
  while (i < j && isPySpace(s.charCodeAt(i))) i++;
  while (right && j > i && isPySpace(s.charCodeAt(j - 1))) j--;
  return s.slice(i, j);
}

/** Python `s.split()`. */
export const pySplit = (s: string) => s.split(PY_SPACE_RUN).filter(Boolean);

/** Python `s.isspace()`: false for the empty string. */
export function pyIsSpace(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (!isPySpace(s.charCodeAt(i))) return false;
  return s.length > 0;
}

/** Python `len(s)`: code points, not UTF-16 units. */
export function cpLen(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++, n++) {
    // A surrogate pair is one character.
    if ((s.charCodeAt(i) & 0xfc00) === 0xd800 && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) i++;
  }
  return n;
}

/** Python `s[:n]`. */
export const cpHead = (s: string, n: number) => Array.from(s).slice(0, n).join("");

/** Characters indexable like a Python string (split only when the text has surrogates). */
const chars = (s: string): ArrayLike<string> => (/[\ud800-\udfff]/.test(s) ? Array.from(s) : s);

/** Lowercase and strip accents: 'Oxígeno' -> 'oxigeno', 'CO₂' -> 'co2'. */
export const fold = (text: string) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Drop English plural endings so 'branches' and 'branch' compare equal. */
export function stem(word: string): string {
  const size = cpLen(word);
  if (size >= 5 && word.endsWith("es") && /(?:ch|sh|x|z|ss)$/.test(word.slice(0, -2))) {
    return word.slice(0, -2);
  }
  if (size >= 4 && word.endsWith("s") && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

export const sentenceSpans = (text: string): [number, number][] =>
  Array.from(text.matchAll(SENTENCE), (m) => [m.index, m.index + m[0].length]);

/** Python's max(bisect_right(starts, at) - 1, 0). */
function spanIndex(starts: number[], at: number): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (starts[mid] <= at) low = mid + 1;
    else high = mid;
  }
  return Math.max(low - 1, 0);
}

export function tokenize(text: string): Token[] {
  const starts = sentenceSpans(text).map(([s]) => s);
  const clauses = Array.from(text.matchAll(CLAUSE), (m) => m.index);
  const tokens: Token[] = [];
  for (const match of text.matchAll(WORD)) {
    const norm = fold(match[0]);
    if (!norm) continue;
    const start = match.index;
    const end = start + match[0].length;
    tokens.push({
      surface: match[0],
      norm,
      stem: stem(norm),
      start,
      end,
      sentence: spanIndex(starts, start),
      stop: STOPWORDS.has(norm) || /^['’]t(?![\p{L}\p{N}_])/iu.test(text.slice(end)),
      clause: spanIndex(clauses, start),
    });
  }
  return tokens;
}

export const contentTokens = (tokens: Token[]) => tokens.filter((t) => !t.stop);

/** Comparable form of an answer-key term: content-word stems joined without spaces. */
export const termKey = (phrase: string) =>
  contentTokens(tokenize(phrase))
    .map((t) => t.stem)
    .join("");

/**
 * Optimal string alignment distance (insert, delete, substitute, swap two neighbours).
 * Returns limit + 1 whenever the true distance is larger than limit.
 */
export function osaDistance(left: string, right: string, limit: number): number {
  const a = chars(left);
  const b = chars(right);
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let beforePrev: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = new Array<number>(b.length + 1).fill(0);
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], beforePrev[j - 2] + 1);
      }
    }
    // Row minimums never decrease, so once a whole row is past the limit we can stop.
    if (Math.min(...row) > limit) return limit + 1;
    beforePrev = prev;
    prev = row;
  }
  return Math.min(prev[b.length], limit + 1);
}

const SOUND_RULES: [RegExp, string][] = [
  [/[^a-z]/g, ""],
  [/ph/g, "f"],
  [/gh/g, ""],
  [/ck/g, "k"],
  [/ch/g, "k"],
  [/[ts]io/g, "s"],
  [/dg/g, "j"],
  [/q/g, "k"],
  [/x/g, "ks"],
  [/z/g, "s"],
  [/v/g, "f"],
  [/c(?=[eiy])/g, "s"],
  [/c/g, "k"],
  [/g(?=[eiy])/g, "j"],
  [/^kn/g, "n"],
  [/^wr/g, "r"],
  [/^ps/g, "s"],
  [/(?<=.)h/g, ""],
  // A "w" that ends a vowel is not sounded: "glukows" sounds like glucose.
  [/(?<=[aeiouy])w(?![aeiouy])/g, ""],
  [/(.)\1+/g, "$1"],
];

/** Sound-alike skeleton: 'mitokndria' and 'mitochondria' both become 'mtkndr'. */
export function skeleton(word: string): string {
  let sound = word;
  for (const [pattern, replacement] of SOUND_RULES) sound = sound.replace(pattern, replacement);
  if (!sound) return "";
  return (sound[0] + sound.slice(1).replace(/[aeiouy]/g, "")).replace(/(.)\1+/g, "$1");
}

/** Indonesian and Spanish words mapped to the English word the answer key uses. */
export const LEXICON = new Map<string, string>(
  Object.entries({
    // Indonesian: biology
    sel: "cell",
    mitokondria: "mitochondria",
    glukosa: "glucose",
    gula: "sugar",
    oksigen: "oxygen",
    karbondioksida: "carbon dioxide",
    karbon: "carbon",
    dioksida: "dioxide",
    energi: "energy",
    tenaga: "energy",
    sitoplasma: "cytoplasm",
    glikolisis: "glycolysis",
    piruvat: "pyruvate",
    respirasi: "respiration",
    pernapasan: "respiration",
    limbah: "waste",
    sisa: "waste",
    membran: "membrane",
    inti: "nucleus",
    fotosintesis: "photosynthesis",
    klorofil: "chlorophyll",
    cahaya: "light",
    tumbuhan: "plant",
    daun: "leaf",
    simpan: "store",
    disimpan: "store",
    menyimpan: "store",
    pecah: "split",
    dipecah: "split",
    memecah: "split",
    masuk: "go",
    melepaskan: "released",
    dilepaskan: "released",
    // Indonesian: physics
    arus: "current",
    listrik: "electric",
    tegangan: "voltage",
    voltase: "voltage",
    hambatan: "resistance",
    resistansi: "resistance",
    muatan: "charge",
    elektron: "electron",
    kawat: "wire",
    kabel: "wire",
    rangkaian: "circuit",
    sirkuit: "circuit",
    dorong: "push",
    mendorong: "push",
    dorongan: "push",
    aliran: "flow",
    mengalir: "flow",
    mengalirkan: "flow",
    lambat: "slow",
    memperlambat: "slow",
    menghambat: "slow",
    naik: "increase",
    bertambah: "increase",
    meningkat: "increase",
    turun: "decrease",
    berkurang: "decrease",
    menurun: "decrease",
    kali: "times",
    dikali: "multiplied",
    dikalikan: "multiplied",
    // Indonesian: civics
    pemerintah: "government",
    presiden: "president",
    parlemen: "parliament",
    dpr: "parliament",
    kongres: "congress",
    undang: "law",
    hukum: "law",
    pengadilan: "court",
    mahkamah: "court",
    hakim: "judge",
    konstitusi: "constitution",
    legislatif: "legislative",
    eksekutif: "executive",
    yudikatif: "judicial",
    cabang: "branch",
    lembaga: "branch",
    kekuasaan: "power",
    membatasi: "limit",
    batasi: "limit",
    mengawasi: "check",
    pengawasan: "check",
    seimbang: "balance",
    keseimbangan: "balance",
    membuat: "make",
    bikin: "make",
    menjalankan: "carries",
    melaksanakan: "carries",
    menafsirkan: "interprets",
    tiga: "three",
    terlalu: "too",
    berkuasa: "powerful",
    // Indonesian: cause and effect
    karena: "because",
    sehingga: "so",
    jadi: "so",
    maka: "so",
    kalau: "if",
    jika: "if",
    menghasilkan: "produce",
    hasilkan: "produce",
    menyebabkan: "cause",
    // Spanish: biology
    celula: "cell",
    mitocondria: "mitochondria",
    glucosa: "glucose",
    azucar: "sugar",
    oxigeno: "oxygen",
    dioxido: "carbon dioxide",
    carbono: "carbon",
    agua: "water",
    energia: "energy",
    citoplasma: "cytoplasm",
    glucolisis: "glycolysis",
    respiracion: "respiration",
    desecho: "waste",
    residuo: "waste",
    almacena: "store",
    divide: "split",
    // Spanish: physics
    corriente: "current",
    voltaje: "voltage",
    resistencia: "resistance",
    carga: "charge",
    electrones: "electron",
    cable: "wire",
    circuito: "circuit",
    empuja: "push",
    empujar: "push",
    flujo: "flow",
    fluye: "flow",
    lento: "slow",
    frena: "slow",
    aumenta: "increase",
    sube: "increase",
    disminuye: "decrease",
    baja: "decrease",
    multiplicado: "multiplied",
    veces: "times",
    // Spanish: civics
    gobierno: "government",
    presidente: "president",
    congreso: "congress",
    parlamento: "parliament",
    ley: "law",
    leyes: "law",
    tribunal: "court",
    tribunales: "court",
    corte: "court",
    juez: "judge",
    jueces: "judge",
    constitucion: "constitution",
    legislativo: "legislative",
    ejecutivo: "executive",
    rama: "branch",
    poder: "power",
    poderes: "power",
    limita: "limit",
    limitar: "limit",
    equilibrio: "balance",
    hace: "make",
    aplica: "carries",
    interpreta: "interprets",
    tres: "three",
    demasiado: "too",
    poderoso: "powerful",
    poderosa: "powerful",
    // Spanish: cause and effect
    porque: "because",
    entonces: "so",
    cuando: "when",
    produce: "produce",
    causa: "cause",
  }),
);

// Indonesian words that are also English words: read in a sentence with Indonesian function
// words only. "karbondioksida dan air" has water; "oxygen from the air" does not.
export const INDONESIAN_ONLY = new Map([["air", "water"]]);

/** English equivalent of a folded learner word (also tries its stem and Indonesian "-nya"). */
export function translate(norm: string): string | null {
  for (const candidate of [norm, stem(norm), norm.endsWith("nya") ? norm.slice(0, -3) : norm]) {
    const english = LEXICON.get(candidate);
    if (english !== undefined) return english;
  }
  return null;
}

// Handwriting OCR confusions: 0/o, 1 and | for l (or i), 5/s, "rn" for "m", "vv" for "w".
const OCR_AS_L: Record<string, string> = { "0": "o", "1": "l", "5": "s", "|": "l" };
const OCR_AS_I: Record<string, string> = { "0": "o", "1": "i", "5": "s", "|": "i" };
// From this length a sound-alike spelling with the right first letter counts however many
// letters differ: "chlorofil" is chlorophyll. Shorter words share sound patterns too often.
const LONG_WORD = 8;
// A word written for another with the same sound: "it brakes into two".
const SOUND_ALIKES = new Map([
  ["brake", "break"],
  ["braking", "breaking"],
]);
// Verbs after which "to" can be "too" by sound: "no branch gets to powerful".
const LINKING = `is are was were be been being get gets got gotten getting become becomes becoming became
  grow grows growing grew`.split(/\s+/);
// What a count of two is made of: "it brakes into too peices" is two pieces.
const PIECES = ["piece", "molecule", "part", "half", "halve"];

function ocrReadings(word: string): string[] {
  const readings = [];
  for (const table of [OCR_AS_L, OCR_AS_I]) {
    const reading = word
      .replace(/[015|]/g, (c) => table[c])
      .split("rn")
      .join("m")
      .split("vv")
      .join("w");
    if (reading !== word) readings.push(reading);
  }
  return readings;
}

const classified = new Map<string, Reason | null>();

/**
 * Both strings are comparable keys (see termKey). `translated` is the English key of the
 * learner's word when it is an Indonesian or Spanish word from the lexicon.
 */
export function classify(
  learner: string,
  target: string,
  translated: string | null = null,
): Reason | null {
  const key = `${learner}\0${target}\0${translated ?? "\u0001"}`;
  let reason = classified.get(key);
  if (reason === undefined) {
    // Same bound as Python's lru_cache, so a long session cannot grow it forever.
    if (classified.size >= 65_536) classified.clear();
    reason = compare(learner, target, translated);
    classified.set(key, reason);
  }
  return reason;
}

function compare(learner: string, target: string, translated: string | null): Reason | null {
  if (learner === target) return "exact";
  if (ocrReadings(learner).includes(target)) return "ocr_noise_fix";
  if (translated !== null && translated === target) return "bilingual_codeswitch";
  // A plural spelled by sound: "lawz" or "lawes" for laws, "leafs" for leaves.
  if (
    (learner.endsWith("z") && stem(learner.slice(0, -1) + "s") === target) ||
    (learner.endsWith("es") && stem(learner.slice(0, -2) + "s") === target) ||
    (learner.endsWith("f") && target.endsWith("ve") && learner.slice(0, -1) === target.slice(0, -2)) ||
    SOUND_ALIKES.get(learner) === target
  ) {
    return "phonetic_match";
  }
  const size = chars(target).length;
  const length = chars(learner).length;
  // Terms of three letters or less (atp, co2, dna) only match exactly or by alias.
  if (size <= 3 || length < 3 || Math.abs(length - size) > 3) return null;
  // "f" for "ph" is one sound, not two typos: "fizics", "chlorofil".
  const said = learner.replaceAll("ph", "f");
  const meant = target.replaceAll("ph", "f");
  const distance = osaDistance(said, meant, 3);
  const l = chars(said);
  const t = chars(meant);
  if (
    size >= 6 &&
    skeleton(learner) === skeleton(target) &&
    (distance <= 3 || (size >= LONG_WORD && l[0] === t[0]))
  ) {
    return "phonetic_match";
  }
  // A short word two letters shorter than the term is another word: "makes" is not "market".
  if (l.length <= 4 && t.length - l.length >= 2) return null;
  // A typo keeps the first letter, or swaps the first two ("increase" is not "decrease").
  const sameStart = l[0] === t[0] || (l[0] === t[1] && l[1] === t[0]);
  const limit = size <= 5 ? 1 : size <= 9 ? 2 : 3;
  return distance <= limit && sameStart ? "edit_distance" : null;
}

/**
 * Read a sound-alike from its neighbours in the same clause.
 *
 * "two" right after "into" or before what is counted: "split into to pyruvate", "too peices".
 * "too" after a linking verb, or one spelled by sound, and before a word `too` accepts: "no branch
 * gets to powerful", "geting to powerful". Null: the word as written.
 */
export function soundsLike(tokens: Token[], i: number, too: (after: Token) => boolean): string | null {
  const token = tokens[i];
  if (!["to", "too", "two", "won"].includes(token.norm)) return null;
  const [before, after] = [i - 1, i + 1].map((j) =>
    j >= 0 && j < tokens.length && tokens[j].clause === token.clause ? tokens[j] : null,
  );
  if (token.norm === "won") return !token.stop && after?.norm === "branch" ? "one" : null;
  if (
    before?.norm === "into" ||
    (after &&
      (PIECES.some((piece) => classify(after.stem, piece) !== null) ||
        (token.norm === "too" && !after.stop && after.stem !== after.norm)))
  ) {
    return token.norm === "two" ? null : "two";
  }
  // Only a sound-alike: "going" is one letter from "growing" but is another word.
  const linked =
    before !== null &&
    LINKING.some((verb) => ["exact", "phonetic_match"].includes(classify(before.norm, verb) ?? ""));
  return (token.norm === "to" || token.norm === "two") && linked && after && too(after) ? "too" : null;
}
