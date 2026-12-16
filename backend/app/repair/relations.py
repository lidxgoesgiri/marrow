"""Evidence required for specific questions in the bundled lessons."""

import json
from functools import cache

from app.audit.semantic_engine import DENIALS, ConceptGrade
from app.demo.catalog import DATA
from app.normalize.tokenizer import Token


@cache
def _rules() -> dict:
    return json.loads((DATA / "practice_rules.json").read_text(encoding="utf-8"))


def answers_relation(pack_id: str, found: ConceptGrade, tokens: list[Token]) -> bool | None:
    """Match ordered roles in one sentence. None delegates to the generic question grader."""
    rule = _rules().get(f"{pack_id}/{found.concept.id}")
    if not rule:
        return None

    groups = {word: key for key, words in rule["groups"].items() for word in words.split()}
    ignore = set(rule["ignore"].split())
    # Use a rescued spelling only for a single word. A phrase match cannot change word order.
    rescued = {
        hit.start: hit.form
        for hit in found.hits
        if " " not in hit.surface and " " not in hit.form and hit.reason != "exact"
    }
    sentences: dict[int, list[str]] = {}
    for token in tokens:
        words = sentences.setdefault(token.sentence, [])
        if token.norm in DENIALS or token.norm == "cannot":
            words.append("!")
        elif token.norm not in ignore:
            word = groups.get(token.norm, groups.get(token.stem))
            if not word and token.start in rescued:
                form = rescued[token.start]
                word = groups.get(form, form)
            words.append(word or token.stem)

    matched = False
    for words in sentences.values():
        sentence = " " + " ".join(words) + " "
        if any(f" {phrase} " in sentence for phrase in rule["conflicts"]):
            return False
        # A stated product is evidence too. An otherwise valid verb cannot override it.
        if "products" in rule:
            for i, word in enumerate(words):
                if word == "into" or (word == "to" and i and words[i - 1] == "convert"):
                    result = " ".join(words[i + 1 :])
                    if not any(result == p or result.startswith(p + " ") for p in rule["products"]):
                        return False
        for phrase in rule["relations"]:
            at = sentence.find(f" {phrase} ")
            if at >= 0 and "!" not in sentence[:at].split()[-2:]:
                matched = True
    return matched
