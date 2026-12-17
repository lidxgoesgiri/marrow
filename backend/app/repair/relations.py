"""Evidence required for specific questions in the bundled lessons."""

import json
import re
from functools import cache

from app.audit.semantic_engine import DENIALS, RANK, ConceptGrade
from app.demo.catalog import DATA
from app.normalize.bilingual import translate
from app.normalize.compare import classify
from app.normalize.tokenizer import Token, stem

# Words that deny the rest of their clause: "no glucose splits", "nothing slows the current".
NO = DENIALS | frozenset("cannot no nothing none nobody neither nor nada".split())
# A sentence that calls itself wrong states nothing: "False, resistance slows the current."
FALSE = frozenset("false wrong incorrect untrue salah falso falsa".split())
# A new clause starts: a denial before it no longer reaches what follows.
BUT = frozenset("but tapi tetapi namun pero instead".split())
# Products listed one after another: "two pyruvate and two ATP".
AND = frozenset("and dan y plus".split())
# What follows one of these is about something else: "pyruvate, which then moves into ...".
RELATIVE = frozenset("which that who then before after where when while because yang que".split())
# Symbols between words, read as the words a learner would say for them.
SYMBOLS = re.compile(r"->|→|=>|=|×|\*|·|/|÷|\+")
SYMBOL_WORDS = {"->": "into", "→": "into", "=>": "into", "=": "equal", "+": "plus"}
SYMBOL_WORDS |= dict.fromkeys(("×", "*", "·"), "times") | dict.fromkeys(("/", "÷"), "divide")


@cache
def _rules() -> dict:
    return json.loads((DATA / "practice_rules.json").read_text(encoding="utf-8"))


@cache
def _vocabulary(key: str) -> tuple[str, ...]:
    """Every word a rule names, in a fixed order, for reading typos of them."""
    rule = _rules()[key]
    words = [w for group, members in rule["groups"].items() for w in (group, *members.split())]
    phrases = (*rule["relations"], *rule["conflicts"], *rule.get("products", []))
    for phrase in (*phrases, *rule.get("extras", [])):
        words += phrase.split()
    return tuple(dict.fromkeys(w for w in words if w != "!"))


def _role(
    token: Token, key: str, groups: dict[str, str], rescued: dict[int, str], ignore: list[str]
) -> str | None:
    """The rule's word for a learner word: its group, a key term read through a typo or another
    language, or the closest word the rule names. None: a typo of a word the rule ignores."""
    for word in (token.norm, token.stem):
        if word in groups:
            return groups[word]
    if token.start in rescued:
        word = rescued[token.start]
        return groups.get(word, word)
    if token.stop:
        return token.stem
    english = translate(token.norm)
    if english and " " not in english:
        word = stem(english)
        return groups.get(word, word)
    best = None
    for word in (*_vocabulary(key), *ignore):
        reason = classify(token.stem, word)
        if reason and (best is None or RANK[reason] < RANK[best[0]]):
            best = (reason, word)
    if best is None:
        return token.stem
    # "the curent gos down": "gos" is "goes", which the rule leaves out.
    return None if best[1] in ignore else groups.get(best[1], best[1])


def _at(words: list[str], phrase: str) -> list[int]:
    want = phrase.split()
    return [i for i in range(len(words)) if words[i : i + len(want)] == want]


def _said(words: list[str], clauses: list[int], i: int) -> bool:
    """No denial before words[i] in its clause: "glycolysis does not ever split glucose"."""
    j = i
    while j > 0 and clauses[j - 1] == clauses[i] and words[j - 1] != "|":
        j -= 1
        if words[j] == "!":
            return False
    return True


def _products(rule: dict, words: list[str], clauses: list[int], i: int) -> bool:
    """What follows a product slot lists products and side products, at least one product."""
    items: list[list[str]] = [[]]
    for j in range(i + 1, len(words)):
        if words[j] in RELATIVE or words[j] == "|":
            break
        if words[j] in AND or clauses[j] != clauses[j - 1]:
            items.append([])
        else:
            items[-1].append(words[j])
    listed = [" ".join(item) + " " for item in items if item]

    def named(item: str, names: list[str]) -> bool:
        return any(item.startswith(name + " ") for name in names)

    products = rule["products"]
    return (
        bool(listed)
        and any(named(item, products) for item in listed)
        and all(named(item, products + rule.get("extras", [])) for item in listed)
    )


def answers_relation(
    pack_id: str, concept_id: str, graded: list[ConceptGrade], tokens: list[Token], text: str
) -> bool | None:
    """Match ordered roles in one sentence. None delegates to the generic question grader."""
    key = f"{pack_id}/{concept_id}"
    rule = _rules().get(key)
    if not rule:
        return None

    groups = {word: group for group, words in rule["groups"].items() for word in words.split()}
    ignore = rule["ignore"].split()
    # A key term of any idea read through a typo or another language. Single words only: a
    # phrase match cannot change word order.
    rescued = {
        hit.start: stem(hit.form)
        for g in graded
        for hit in g.hits
        if " " not in hit.surface and " " not in hit.form and hit.reason != "exact"
    }
    sentences: dict[int, tuple[list[str], list[int]]] = {}
    false: set[int] = set()
    before: Token | None = None
    for token in tokens:
        words, clauses = sentences.setdefault(token.sentence, ([], []))
        if before and before.sentence == token.sentence:
            for symbol in SYMBOLS.findall(text[before.end : token.start]):
                words.append(SYMBOL_WORDS[symbol])
                clauses.append(token.clause)
        before = token
        if token.norm in FALSE:
            false.add(token.sentence)
        if token.norm in NO:
            word = "!"
        elif token.norm in BUT:
            word = "|"
        elif token.norm in ignore or token.stem in ignore:
            continue
        else:
            word = _role(token, key, groups, rescued, ignore)
            if word is None:
                continue
        # "voltase V" names one thing, once.
        if not words or words[-1] != word:
            words.append(word)
            clauses.append(token.clause)

    matched = False
    for sentence, (words, clauses) in sentences.items():
        if any(
            _said(words, clauses, i) for phrase in rule["conflicts"] for i in _at(words, phrase)
        ):
            return False
        # A stated product is evidence too. An otherwise valid verb cannot override it.
        if "products" in rule:
            for i, word in enumerate(words):
                if word in RELATIVE:
                    break
                slot = word == "into" or (word == "to" and i and words[i - 1] == "convert")
                if slot and _said(words, clauses, i) and not _products(rule, words, clauses, i):
                    return False
        if sentence not in false and any(
            _said(words, clauses, i) for phrase in rule["relations"] for i in _at(words, phrase)
        ):
            matched = True
    return matched
