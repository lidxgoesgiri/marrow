// Mirror of backend/app/repair/relations.py. Rules belong to bundled questions only.
import rules from "@/lib/demo/data/practice_rules.json";
import type { Token } from "./normalize";
import { DENIALS, type ConceptGrade } from "./semantic";

interface Rule {
  groups: Record<string, string>;
  ignore: string;
  conflicts: string[];
  relations: string[];
  products?: string[];
}

export function answersRelation(packId: string, found: ConceptGrade, tokens: Token[]): boolean | null {
  const rule = (rules as Record<string, Rule>)[`${packId}/${found.concept.id}`];
  if (!rule) return null;
  const groups = new Map<string, string>();
  for (const [key, words] of Object.entries(rule.groups)) {
    for (const word of words.split(" ")) groups.set(word, key);
  }
  const ignore = new Set(rule.ignore.split(" "));
  const rescued = new Map(
    found.hits.filter((h) => !h.surface.includes(" ") && !h.form.includes(" ") && h.reason !== "exact")
      .map((h) => [h.start, h.form]),
  );
  const sentences = new Map<number, string[]>();
  for (const token of tokens) {
    const words = sentences.get(token.sentence) ?? [];
    sentences.set(token.sentence, words);
    if (DENIALS.has(token.norm) || token.norm === "cannot") {
      words.push("!");
    } else if (!ignore.has(token.norm)) {
      const form = rescued.get(token.start);
      words.push(groups.get(token.norm) ?? groups.get(token.stem) ?? (form ? groups.get(form) ?? form : token.stem));
    }
  }

  let matched = false;
  for (const words of sentences.values()) {
    const sentence = " " + words.join(" ") + " ";
    if (rule.conflicts.some((phrase) => sentence.includes(" " + phrase + " "))) return false;
    if (rule.products) {
      for (const [i, word] of words.entries()) {
        if (word === "into" || (word === "to" && words[i - 1] === "convert")) {
          const result = words.slice(i + 1).join(" ");
          if (!rule.products.some((p) => result === p || result.startsWith(p + " "))) return false;
        }
      }
    }
    for (const phrase of rule.relations) {
      const at = sentence.indexOf(" " + phrase + " ");
      if (at >= 0 && !sentence.slice(0, at).trim().split(" ").slice(-2).includes("!")) matched = true;
    }
  }
  return matched;
}
