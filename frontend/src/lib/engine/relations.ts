// Mirror of backend/app/repair/relations.py. Rules belong to bundled questions only.
import rules from "@/lib/demo/data/practice_rules.json";
import { type Token, classify, stem, translate } from "./normalize";
import { type ConceptGrade, DENIALS, RANK } from "./semantic";

interface Rule {
  groups: Record<string, string>;
  ignore: string;
  conflicts: string[];
  relations: string[];
  products?: string[];
  extras?: string[];
}

const words = (text: string) => text.split(" ");
// Words that deny the rest of their clause: "no glucose splits", "nothing slows the current".
const NO = new Set([...DENIALS, ...words("cannot no nothing none nobody neither nor nada")]);
// A sentence that calls itself wrong states nothing: "False, resistance slows the current."
const FALSE = new Set(words("false wrong incorrect untrue salah falso falsa"));
// A new clause starts: a denial before it no longer reaches what follows.
const BUT = new Set(words("but tapi tetapi namun pero instead"));
// Products listed one after another: "two pyruvate and two ATP".
const AND = new Set(words("and dan y plus"));
// What follows one of these is about something else: "pyruvate, which then moves into ...".
const RELATIVE = new Set(words("which that who then before after where when while because yang que"));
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

const vocabularies = new Map<string, string[]>();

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
    const reason = classify(token.stem, word);
    if (reason && (best === null || RANK[reason] < best[0])) best = [RANK[reason], word];
  }
  if (best === null) return token.stem;
  // "the curent gos down": "gos" is "goes", which the rule leaves out.
  return ignore.includes(best[1]) ? null : groups.get(best[1]) ?? best[1];
}

function at(list: string[], phrase: string): number[] {
  const want = words(phrase);
  const found: number[] = [];
  for (let i = 0; i < list.length; i++) {
    if (want.every((w, k) => list[i + k] === w)) found.push(i);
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

/** What follows a product slot lists products and side products, at least one product. */
function products(rule: Rule, list: string[], clauses: number[], i: number): boolean {
  const items: string[][] = [[]];
  for (let j = i + 1; j < list.length; j++) {
    if (RELATIVE.has(list[j]) || list[j] === "|") break;
    if (AND.has(list[j]) || clauses[j] !== clauses[j - 1]) items.push([]);
    else items[items.length - 1].push(list[j]);
  }
  const listed = items.filter((item) => item.length).map((item) => item.join(" ") + " ");
  const named = (item: string, names: string[]) => names.some((name) => item.startsWith(name + " "));
  const made = rule.products ?? [];
  return (
    listed.length > 0 &&
    listed.some((item) => named(item, made)) &&
    listed.every((item) => named(item, [...made, ...(rule.extras ?? [])]))
  );
}

export function answersRelation(
  packId: string,
  conceptId: string,
  graded: ConceptGrade[],
  tokens: Token[],
  text: string,
): boolean | null {
  const key = `${packId}/${conceptId}`;
  const rule = (rules as Record<string, Rule>)[key];
  if (!rule) return null;
  const groups = new Map<string, string>();
  for (const [group, members] of Object.entries(rule.groups)) {
    for (const word of words(members)) groups.set(word, group);
  }
  const ignore = words(rule.ignore);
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
  const sentences = new Map<number, [string[], number[]]>();
  const untrue = new Set<number>();
  let before: Token | null = null;
  for (const token of tokens) {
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
    let word: string | null;
    if (NO.has(token.norm)) word = "!";
    else if (BUT.has(token.norm)) word = "|";
    else if (ignore.includes(token.norm) || ignore.includes(token.stem)) continue;
    else word = role(token, key, rule, groups, rescued, ignore);
    if (word === null) continue;
    // "voltase V" names one thing, once.
    if (!list.length || list[list.length - 1] !== word) {
      list.push(word);
      clauses.push(token.clause);
    }
  }

  let matched = false;
  for (const [sentence, [list, clauses]] of sentences) {
    if (rule.conflicts.some((phrase) => at(list, phrase).some((i) => said(list, clauses, i)))) return false;
    // A stated product is evidence too. An otherwise valid verb cannot override it.
    if (rule.products) {
      for (const [i, word] of list.entries()) {
        if (RELATIVE.has(word)) break;
        const slot = word === "into" || (word === "to" && i > 0 && list[i - 1] === "convert");
        if (slot && said(list, clauses, i) && !products(rule, list, clauses, i)) return false;
      }
    }
    if (
      !untrue.has(sentence) &&
      rule.relations.some((phrase) => at(list, phrase).some((i) => said(list, clauses, i)))
    ) {
      matched = true;
    }
  }
  return matched;
}
