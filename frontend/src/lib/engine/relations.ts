// Mirror of backend/app/repair/relations.py. Rules belong to bundled questions only.
import rules from "@/lib/demo/data/practice_rules.json";
import { STOPWORDS, type Token, classify, soundsLike, stem, translate } from "./normalize";
import { ARTICLES, type ConceptGrade, DENIALS, NUMBERS, RANK, ratherThan } from "./semantic";

interface Rule {
  groups: Record<string, string>;
  ignore: string;
  source?: string;
  held?: string[];
  conflicts: string[];
  relations: string[];
  products?: string[];
  extras?: string[];
  not_products?: string[];
  elsewhere?: string[];
  moves?: Record<string, string>;
  verbs?: Record<string, string>;
  list?: boolean;
  short?: string | boolean;
}

/** "said": the answer states the idea. "against": it states the opposite, or denies the idea. "absent": neither. */
export type Verdict = "said" | "against" | "absent";

const words = (text: string) => text.split(" ");
// Words that deny the rest of their clause: "no glucose splits", "nothing slows the current".
export const NO = new Set([...DENIALS, ...words("cannot no nothing none nobody neither nor nada")]);
// A sentence that calls itself wrong states nothing: "False, resistance slows the current."
const FALSE = new Set(words("false wrong incorrect untrue salah falso falsa"));
// A new clause starts: a denial before it no longer reaches what follows.
export const BUT = new Set(words("but tapi tetapi namun pero instead"));
// Products listed one after another: "two pyruvate and two ATP".
const AND = new Set(words("and dan y plus"));
// What follows one of these is about something else: "pyruvate, which then moves into ...".
const RELATIVE = new Set(words("which that who then before after where when while because yang que"));
// Words that point back at the pieces just named: "Those molecules are oxygen."
const BACK = new Set(words("they those these both them keduanya mereka ambos ambas ellos ellas"));
// Symbols between words, read as the words a learner would say for them.
const SYMBOLS = /->|→|=>|=|×|\*|·|\/|÷|\+/g;
const SYMBOL_WORDS: Record<string, string> = {
  "->": "into",
  "→": "into",
  "=>": "into",
  "=": "equal",
  "+": "plus",
  "×": "times",
  "*": "times",
  "·": "times",
  "/": "divide",
  "÷": "divide",
};

const FLIP: Record<string, string> = { up: "down", down: "up" };

const vocabularies = new Map<string, string[]>();
const phraseLists = new Map<string, [string[], boolean][]>();

/** Every word a rule names, in a fixed order, for reading typos of them. */
function vocabulary(key: string, rule: Rule): string[] {
  let found = vocabularies.get(key);
  if (!found) {
    const all = Object.entries(rule.groups).flatMap(([group, members]) => [group, ...words(members)]);
    for (const phrase of [...rule.relations, ...rule.conflicts, ...(rule.products ?? []), ...(rule.extras ?? [])]) {
      all.push(...words(phrase));
    }
    found = [...new Set(all.filter((w) => w !== "!"))];
    vocabularies.set(key, found);
  }
  return found;
}

/**
 * Each phrase of a rule, with true when it states the idea and false when it goes against it.
 *
 * "moves" names two things and the way each goes, the first one up: {"resistance": "up",
 * "current": "down"}. Both written that way, or both the other way, in any order and with the
 * direction word before or after each ("more resistance, less current", "current falls as
 * resistance rises"), states the idea; only one of them turned round goes against it. So does
 * "resistance lowers the current". "verbs" are groups that move the second thing a way when they
 * act on it: {"slow": "down"} reads "resistance slows the current down" as one move, not as two
 * things going down.
 */
function phrases(key: string, rule: Rule): [string[], boolean][] {
  let found = phraseLists.get(key);
  if (!found) {
    const all: [string, boolean][] = [
      ...rule.relations.map((p): [string, boolean] => [p, true]),
      ...rule.conflicts.map((p): [string, boolean] => [p, false]),
    ];
    if (rule.moves) {
      const [[first, up], [second, way]] = Object.entries(rule.moves);
      for (const [word, turn] of Object.entries({ [way]: way, [FLIP[way]]: FLIP[way], ...rule.verbs })) {
        const right = turn === way;
        all.push([`${first} ${word} ${second}`, right]);
        for (const one of [up, FLIP[up]]) {
          const sides: [string[], string[]] = [
            [`${one} ${first}`, `${first} ${one}`],
            [`${word} ${second}`, `${second} ${word}`],
          ];
          for (const [left, other] of [sides, [sides[1], sides[0]]]) {
            for (const a of left) for (const b of other) all.push([`${a} ${b}`, right === (one === up)]);
          }
        }
      }
    }
    found = all.map(([p, right]): [string[], boolean] => [words(p), right]);
    phraseLists.set(key, found);
  }
  return found;
}

/**
 * The rule's word for a learner word: its group, a key term read through a typo or another
 * language, or the closest word the rule names. Null: a typo of a word the rule ignores.
 */
function role(
  token: Token,
  key: string,
  rule: Rule,
  groups: Map<string, string>,
  rescued: Map<number, string>,
  ignore: string[],
): string | null {
  for (const word of [token.norm, token.stem]) {
    const group = groups.get(word);
    if (group !== undefined) return group;
  }
  const form = rescued.get(token.start);
  if (form !== undefined) return groups.get(form) ?? form;
  if (token.stop) return token.stem;
  const english = translate(token.norm);
  if (english && !english.includes(" ")) {
    const word = stem(english);
    return groups.get(word) ?? word;
  }
  let best: [number, string] | null = null;
  for (const word of [...vocabulary(key, rule), ...ignore]) {
    // An ending the stem cut off can be part of the sound: "lawes" is laws.
    const reason =
      classify(token.stem, word) ?? (classify(token.norm, word) === "phonetic_match" ? "phonetic_match" : null);
    if (reason && (best === null || RANK[reason] < best[0])) best = [RANK[reason], word];
  }
  if (best === null) return token.stem;
  // "the curent gos down": "gos" is "goes", which the rule leaves out.
  return ignore.includes(best[1]) ? null : groups.get(best[1]) ?? best[1];
}

/**
 * [first, last, denied] for each place the phrase is said. A denial inside it is passed over and
 * denies it: "glucose does not split".
 */
function at(list: string[], phrase: string[]): [number, number, boolean][] {
  const found: [number, number, boolean][] = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    let denied = false;
    let whole = true;
    for (const [k, want] of phrase.entries()) {
      while (k && want !== "!" && j < list.length && list[j] === "!") {
        j += 1;
        denied = true;
      }
      if (j === list.length || list[j] !== want) {
        whole = false;
        break;
      }
      j += 1;
    }
    if (whole) found.push([i, j - 1, denied]);
  }
  return found;
}

/** No denial before list[i] in its clause: "glycolysis does not ever split glucose". */
function said(list: string[], clauses: number[], i: number): boolean {
  let j = i;
  while (j > 0 && clauses[j - 1] === clauses[i] && list[j - 1] !== "|") {
    j -= 1;
    if (list[j] === "!") return false;
  }
  return true;
}

/**
 * What follows a product slot lists products and side products, at least one product. A later
 * item that starts with a function word or a word the rule does not name says something else:
 * "pyruvate, this is called glycolysis", "pyruvate, releasing a little energy".
 */
function products(key: string, rule: Rule, list: string[], clauses: number[], i: number): boolean {
  const known = vocabulary(key, rule);
  const items: string[][] = [[]];
  for (let j = i + 1; j < list.length; j++) {
    const word = list[j];
    if (RELATIVE.has(word) || word === "|") break;
    if (AND.has(word) || clauses[j] !== clauses[j - 1]) items.push([]);
    if (AND.has(word)) continue;
    if (items.length > 1 && !items[items.length - 1].length && (STOPWORDS.has(word) || !known.includes(word))) break;
    items[items.length - 1].push(word);
  }
  const listed = items.filter((item) => item.length).map((item) => item.join(" ") + " ");
  const made = rule.products ?? [];
  const wrong = new Set(rule.not_products ?? []);
  // A count alone names the pieces, their unit ignored: "split into two pieces". "Two oxygen"
  // names oxygen, and so does "two smaller molecules of oxygen".
  const named = (item: string, names: string[]) =>
    names.some(
      (name) =>
        (NUMBERS.has(name) ? item === name + " " : item.startsWith(name + " ")) &&
        !item
          .slice(name.length)
          .split(" ")
          .some((w) => wrong.has(w)),
    );
  return (
    listed.length > 0 &&
    listed.some((item) => named(item, made)) &&
    listed.every((item) => named(item, [...made, ...(rule.extras ?? [])]))
  );
}

/**
 * Words that start by pointing back at the pieces and name them as something the step does not
 * make: "Those molecules are oxygen.", "…, and they are both water", "Keduanya adalah oksigen".
 * Past the pointing words, counts and function words, every word names a thing and one of them
 * is not a product.
 */
function namedAgain(rule: Rule, list: string[]): boolean {
  const wrong = new Set(rule.not_products ?? []);
  const things = new Set([
    ...wrong,
    ...[...(rule.products ?? []), ...(rule.extras ?? [])].flatMap((p) => p.split(" ")),
  ]);
  const rest = list
    .slice(1)
    .filter((w) => !AND.has(w) && !BACK.has(w) && !STOPWORDS.has(w) && !NUMBERS.has(w));
  return rest.length > 0 && rest.every((w) => things.has(w)) && rest.some((w) => wrong.has(w));
}

/** The rule's words for each sentence, with the clause of each, and the sentences that call themselves false. */
function sentencesOf(
  key: string,
  rule: Rule,
  graded: ConceptGrade[],
  tokens: Token[],
  text: string,
): [Map<number, [string[], number[]]>, Set<number>] {
  const groups = new Map<string, string>();
  for (const [group, members] of Object.entries(rule.groups)) {
    for (const word of words(members)) groups.set(word, group);
  }
  const ignore = words(rule.ignore);
  const source = rule.source ? words(rule.source) : [];
  // A key term of any idea read through a typo or another language. Single words only: a
  // phrase match cannot change word order.
  const rescued = new Map<number, string>();
  for (const g of graded) {
    for (const hit of g.hits) {
      if (!hit.surface.includes(" ") && !hit.form.includes(" ") && hit.reason !== "exact") {
        rescued.set(hit.start, stem(hit.form));
      }
    }
  }
  const followsToo = new Set<string>();
  for (const [phrase] of phrases(key, rule)) {
    phrase.forEach((word, k) => {
      if (word === "too" && k < phrase.length - 1) followsToo.add(phrase[k + 1]);
    });
  }
  const too = (after: Token) => followsToo.has(role(after, key, rule, groups, rescued, ignore) ?? "");
  const ignored = (t: Token) => ignore.includes(t.norm) || ignore.includes(t.stem);
  const sentences = new Map<number, [string[], number[]]>();
  const untrue = new Set<number>();
  let before: Token | null = null;
  const rather = ratherThan(tokens);
  for (const [i, written] of tokens.entries()) {
    let token = written;
    let entry = sentences.get(token.sentence);
    if (!entry) {
      entry = [[], []];
      sentences.set(token.sentence, entry);
    }
    const [list, clauses] = entry;
    if (before && before.sentence === token.sentence) {
      for (const [symbol] of text.slice(before.end, token.start).matchAll(SYMBOLS)) {
        list.push(SYMBOL_WORDS[symbol]);
        clauses.push(token.clause);
      }
    }
    before = token;
    if (FALSE.has(token.norm)) untrue.add(token.sentence);
    // "used up rather than stored" reads "used up ! stored", as "not stored" does.
    if (i + 1 < tokens.length && rather.has(tokens[i + 1].start)) continue;
    // "If I double resistance" uses a pronoun, unlike "I doubles".
    const after = tokens[i + 1];
    if (token.norm === "i" && after?.sentence === token.sentence &&
        ["double", "halve", "increase", "decrease", "raise", "lower"].includes(after.norm) &&
        key === "physics-ohms-law/inverse") continue;
    // "Cuts the current in half" is one decrease, not two.
    if (token.norm === "half" && list.at(-2) === "down" && list.at(-1) === "current") continue;
    // "Half as large" and "twice as large" each indicate just one direction.
    if (key === "physics-ohms-law/inverse" && ["large", "much", "high", "big"].includes(token.norm) &&
        i >= 2 && tokens[i - 1].norm === "as" && ["twice", "half"].includes(tokens[i - 2].norm) &&
        tokens[i - 2].sentence === token.sentence) continue;
    const read = soundsLike(tokens, i, too);
    if (read) token = { ...token, norm: read, stem: read, stop: STOPWORDS.has(read) };
    let word: string | null;
    if (NO.has(token.norm) || rather.has(token.start)) word = "!";
    else if (BUT.has(token.norm)) word = "|";
    else if (source.includes(token.norm)) {
      // "Made from carbon dioxide" says what goes in; "oxygen from the air" only says which oxygen.
      const what = tokens.slice(i + 1).find((t) => !ARTICLES.has(t.norm));
      if (!what || what.sentence !== token.sentence || ignored(what)) continue;
      word = "from";
    } else if (ignored(token)) continue;
    else word = role(token, key, rule, groups, rescued, ignore);
    if (word === null) continue;
    // "voltase V" names one thing, once.
    if (!list.length || list[list.length - 1] !== word) {
      list.push(word);
      clauses.push(token.clause);
    }
  }
  return [sentences, untrue];
}

/**
 * Drop the conditions an answer holds constant: in "with the same voltage, more resistance means
 * less current" only the rest says which way things go.
 */
function hold(rule: Rule, list: string[], clauses: number[]): void {
  for (const phrase of rule.held ?? []) {
    const wanted = words(phrase);
    for (;;) {
      const found = at(list, wanted).find(([first, , denied]) => !denied && said(list, clauses, first));
      if (!found) break;
      list.splice(found[0], found[1] - found[0] + 1);
      clauses.splice(found[0], found[1] - found[0] + 1);
    }
  }
}

/**
 * Match ordered roles in one sentence. Null: no rule decides, so key terms do.
 *
 * Where phrases overlap, the longest one is read: "resistance goes up, current goes down" holds
 * "up current", but says more than that.
 */
export function relationVerdict(
  packId: string,
  conceptId: string,
  graded: ConceptGrade[],
  tokens: Token[],
  text: string,
): Verdict | null {
  const key = `${packId}/${conceptId}`;
  const rule = (rules as Record<string, Rule>)[key];
  if (!rule) return null;
  const [sentences, untrue] = sentencesOf(key, rule, graded, tokens, text);
  let stated = false;
  let against = false;
  // Pieces named in an earlier sentence, which a later one can point back at.
  let pieces = false;
  for (const [sentence, [list, clauses]] of sentences) {
    hold(rule, list, clauses);
    if (
      pieces &&
      list.length > 0 &&
      (BACK.has(list[0]) || NUMBERS.has(list[0])) &&
      !untrue.has(sentence) &&
      namedAgain(rule, list)
    ) {
      return "against";
    }
    const found: [number, number, boolean, boolean][] = [];
    for (const [phrase, right] of phrases(key, rule)) {
      for (const [first, last, denied] of at(list, phrase)) {
        found.push([first, last, right, denied || untrue.has(sentence) || !said(list, clauses, first)]);
      }
    }
    // Allow a qualified denial followed by a correction within one sentence.
    let affirmed = false;
    let rejected = false;
    for (const [first, last, right, denied] of found) {
      if (found.some(([a, b]) => a <= first && last <= b && b - a > last - first)) continue;
      if (!right && !denied) return "against";
      if (right) {
        affirmed ||= !denied;
        rejected ||= denied;
      }
    }
    stated ||= affirmed;
    against ||= rejected && !affirmed;
    // A stated product is evidence too. An otherwise valid verb cannot override it.
    if (rule.products) {
      for (const [i, word] of list.entries()) {
        if (RELATIVE.has(word)) break;
        const slot = word === "into" || (word === "to" && i > 0 && list[i - 1] === "convert");
        // Not about this step's products: "glucose + oxygen -> ATP" sums up the whole process,
        // "the pyruvate moves into the mitochondria" is the next step.
        const elsewhere = list.slice(0, i).some((w) => (rule.elsewhere ?? []).includes(w));
        if (slot && !elsewhere && said(list, clauses, i)) {
          if (!products(key, rule, list, clauses, i)) return "against";
          // "…into two molecules, and they are oxygen" names the pieces again.
          const back = list.findIndex((w, j) => j > i && BACK.has(w));
          if (back >= 0 && namedAgain(rule, list.slice(back))) return "against";
          pieces = true;
        }
      }
    }
  }
  // "Which two things…?" is answered by naming them; the rule only catches an answer that goes
  // against the idea ("glucose and oxygen come out"), and key terms decide the rest.
  if (rule.list) return against ? "against" : null;
  if (against) return "against";
  return stated ? "said" : "absent";
}

/**
 * The question is answered by naming things ("Which branch makes the laws?"), so a short list of
 * the right key terms is a whole answer.
 */
export function namesAnswer(packId: string, conceptId: string): boolean {
  return Boolean((rules as Record<string, Rule>)[`${packId}/${conceptId}`]?.list);
}

/**
 * One word can answer the question: a name, a place, a direction or an action ("Where…?",
 * "What happens to the current?", "What do the courts do with the laws?").
 */
export function shortAnswer(packId: string, conceptId: string): boolean {
  const rule = (rules as Record<string, Rule>)[`${packId}/${conceptId}`];
  return Boolean(rule?.list || rule?.short);
}

/**
 * The sentence a one-word answer stands for: "interpret" is "The courts interpret the laws."
 * Null when the word is read on its own ("veto").
 */
export function shortSentence(packId: string, conceptId: string, word: string): string | null {
  const template = (rules as Record<string, Rule>)[`${packId}/${conceptId}`]?.short;
  return typeof template === "string" ? template.replaceAll("{}", () => word) : null;
}

/** Whether the answer states the idea's relation. Null delegates to the generic grader. */
export function answersRelation(
  packId: string,
  conceptId: string,
  graded: ConceptGrade[],
  tokens: Token[],
  text: string,
): boolean | null {
  const verdict = relationVerdict(packId, conceptId, graded, tokens, text);
  return verdict === null ? null : verdict === "said";
}
