"""Evidence required for specific questions in the bundled lessons."""

import json
import re
from dataclasses import replace
from functools import cache
from typing import Literal

from app.audit.semantic_engine import ARTICLES, DENIALS, NUMBERS, RANK, ConceptGrade, rather_than
from app.demo.catalog import DATA
from app.normalize.bilingual import translate
from app.normalize.compare import classify, sounds_like
from app.normalize.tokenizer import STOPWORDS, Token, stem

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
# Words that point back at the pieces just named: "Those molecules are oxygen."
BACK = frozenset("they those these both them keduanya mereka ambos ambas ellos ellas".split())
# Symbols between words, read as the words a learner would say for them.
SYMBOLS = re.compile(r"->|→|=>|=|×|\*|·|/|÷|\+")
SYMBOL_WORDS = {"->": "into", "→": "into", "=>": "into", "=": "equal", "+": "plus"}
SYMBOL_WORDS |= dict.fromkeys(("×", "*", "·"), "times") | dict.fromkeys(("/", "÷"), "divide")
FLIP = {"up": "down", "down": "up"}
# "said": the answer states the idea. "against": it states the opposite, or denies the idea.
# "absent": it does neither.
Verdict = Literal["said", "against", "absent"]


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


@cache
def _phrases(key: str) -> tuple[tuple[tuple[str, ...], bool], ...]:
    """Each phrase of a rule, with True when it states the idea and False when it goes against it.

    "moves" names two things and the way each goes, the first one up: {"resistance": "up",
    "current": "down"}. Both written that way, or both the other way, in any order and with the
    direction word before or after each ("more resistance, less current", "current falls as
    resistance rises"), states the idea; only one of them turned round goes against it. So does
    "resistance lowers the current". "verbs" are groups that move the second thing a way when
    they act on it: {"slow": "down"} reads "resistance slows the current down" as one move, not
    as two things going down.
    """
    rule = _rules()[key]
    phrases = [(p, True) for p in rule["relations"]] + [(p, False) for p in rule["conflicts"]]
    if "moves" in rule:
        (first, up), (second, way) = rule["moves"].items()
        for word, turn in {way: way, FLIP[way]: FLIP[way], **rule.get("verbs", {})}.items():
            right = turn == way
            phrases.append((f"{first} {word} {second}", right))
            for one in (up, FLIP[up]):
                sides = (
                    (f"{one} {first}", f"{first} {one}"),
                    (f"{word} {second}", f"{second} {word}"),
                )
                for left, other in (sides, sides[::-1]):
                    phrases += [(f"{a} {b}", right == (one == up)) for a in left for b in other]
    return tuple((tuple(p.split()), right) for p, right in phrases)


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
        # An ending the stem cut off can be part of the sound: "lawes" is laws.
        reason = classify(token.stem, word) or (
            "phonetic_match" if classify(token.norm, word) == "phonetic_match" else None
        )
        if reason and (best is None or RANK[reason] < RANK[best[0]]):
            best = (reason, word)
    if best is None:
        return token.stem
    # "the curent gos down": "gos" is "goes", which the rule leaves out.
    return None if best[1] in ignore else groups.get(best[1], best[1])


def _at(words: list[str], phrase: tuple[str, ...]) -> list[tuple[int, int, bool]]:
    """(first, last, denied) for each place the phrase is said. A denial inside it is passed
    over and denies it: "glucose does not split"."""
    found = []
    for i in range(len(words)):
        j, denied = i, False
        for k, want in enumerate(phrase):
            while k and want != "!" and j < len(words) and words[j] == "!":
                j, denied = j + 1, True
            if j == len(words) or words[j] != want:
                break
            j += 1
        else:
            found.append((i, j - 1, denied))
    return found


def _said(words: list[str], clauses: list[int], i: int) -> bool:
    """No denial before words[i] in its clause: "glycolysis does not ever split glucose"."""
    j = i
    while j > 0 and clauses[j - 1] == clauses[i] and words[j - 1] != "|":
        j -= 1
        if words[j] == "!":
            return False
    return True


def _products(key: str, words: list[str], clauses: list[int], i: int) -> bool:
    """What follows a product slot lists products and side products, at least one product. A
    later item that starts with a function word or a word the rule does not name says something
    else: "pyruvate, this is called glycolysis", "pyruvate, releasing a little energy"."""
    rule, known = _rules()[key], _vocabulary(key)
    items: list[list[str]] = [[]]
    for j in range(i + 1, len(words)):
        word = words[j]
        if word in RELATIVE or word == "|":
            break
        if word in AND or clauses[j] != clauses[j - 1]:
            items.append([])
        if word in AND:
            continue
        if len(items) > 1 and not items[-1] and (word in STOPWORDS or word not in known):
            break
        items[-1].append(word)
    listed = [" ".join(item) + " " for item in items if item]

    products = rule["products"]
    wrong = set(rule.get("not_products", []))

    def named(item: str, names: list[str]) -> bool:
        # A count alone names the pieces, their unit ignored: "split into two pieces". "Two
        # oxygen" names oxygen, and so does "two smaller molecules of oxygen".
        return any(
            (item == name + " " if name in NUMBERS else item.startswith(name + " "))
            and not wrong.intersection(item[len(name) :].split())
            for name in names
        )

    return (
        bool(listed)
        and any(named(item, products) for item in listed)
        and all(named(item, products + rule.get("extras", [])) for item in listed)
    )


def _named_again(key: str, words: list[str]) -> bool:
    """Words that start by pointing back at the pieces and name them as something the step does
    not make: "Those molecules are oxygen.", "…, and they are both water", "Keduanya adalah
    oksigen". Past the pointing words, counts and function words, every word names a thing and
    one of them is not a product."""
    rule = _rules()[key]
    wrong = set(rule.get("not_products", []))
    things = wrong | {w for p in (*rule["products"], *rule.get("extras", [])) for w in p.split()}
    skip = AND | BACK | STOPWORDS
    rest = [w for w in words[1:] if w not in skip and w not in NUMBERS]
    return bool(rest) and all(w in things for w in rest) and not wrong.isdisjoint(rest)


def _sentences(
    key: str, graded: list[ConceptGrade], tokens: list[Token], text: str
) -> tuple[dict[int, tuple[list[str], list[int]]], set[int]]:
    """The rule's words for each sentence, with the clause of each, and the sentences that call
    themselves false."""
    rule = _rules()[key]
    groups = {word: group for group, words in rule["groups"].items() for word in words.split()}
    ignore = rule["ignore"].split()
    source = rule.get("source", "").split()
    # A key term of any idea read through a typo or another language. Single words only: a
    # phrase match cannot change word order.
    rescued = {
        hit.start: stem(hit.form)
        for g in graded
        for hit in g.hits
        if " " not in hit.surface and " " not in hit.form and hit.reason != "exact"
    }
    follows_too = {p[k + 1] for p, _ in _phrases(key) for k in range(len(p) - 1) if p[k] == "too"}

    def too(after: Token) -> bool:
        return _role(after, key, groups, rescued, ignore) in follows_too

    def ignored(token: Token) -> bool:
        return token.norm in ignore or token.stem in ignore

    sentences: dict[int, tuple[list[str], list[int]]] = {}
    false: set[int] = set()
    before: Token | None = None
    rather = rather_than(tokens)
    for i, (token, after) in enumerate(zip(tokens, [*tokens[1:], None], strict=False)):
        words, clauses = sentences.setdefault(token.sentence, ([], []))
        if before and before.sentence == token.sentence:
            for symbol in SYMBOLS.findall(text[before.end : token.start]):
                words.append(SYMBOL_WORDS[symbol])
                clauses.append(token.clause)
        before = token
        if token.norm in FALSE:
            false.add(token.sentence)
        # "used up rather than stored" reads "used up ! stored", as "not stored" does.
        if after and after.start in rather:
            continue
        # "If I double resistance" uses a pronoun, unlike "I doubles".
        if (
            token.norm == "i"
            and after
            and after.sentence == token.sentence
            and after.norm in {"double", "halve", "increase", "decrease", "raise", "lower"}
            and key == "physics-ohms-law/inverse"
        ):
            continue
        # "Cuts the current in half" is one decrease, not two.
        if token.norm == "half" and words[-2:] == ["down", "current"]:
            continue
        # "Half as large" and "twice as large" each indicate just one direction.
        if (
            key == "physics-ohms-law/inverse"
            and token.norm in {"large", "much", "high", "big"}
            and i >= 2
            and tokens[i - 1].norm == "as"
            and tokens[i - 2].norm in {"twice", "half"}
            and tokens[i - 2].sentence == token.sentence
        ):
            continue
        if read := sounds_like(tokens, i, too):
            token = replace(token, norm=read, stem=read, stop=read in STOPWORDS)
        if token.norm in NO or token.start in rather:
            word = "!"
        elif token.norm in BUT:
            word = "|"
        elif token.norm in source:
            # "Made from carbon dioxide" says what goes in; "oxygen from the air" only says
            # which oxygen.
            what = next((t for t in tokens[i + 1 :] if t.norm not in ARTICLES), None)
            if what is None or what.sentence != token.sentence or ignored(what):
                continue
            word = "from"
        elif ignored(token):
            continue
        else:
            word = _role(token, key, groups, rescued, ignore)
            if word is None:
                continue
        # "voltase V" names one thing, once.
        if not words or words[-1] != word:
            words.append(word)
            clauses.append(token.clause)
    return sentences, false


def _hold(rule: dict, words: list[str], clauses: list[int]) -> None:
    """Drop the conditions an answer holds constant: in "with the same voltage, more resistance
    means less current" only the rest says which way things go."""
    for phrase in rule.get("held", []):
        wanted = tuple(phrase.split())
        while found := [
            (first, last)
            for first, last, denied in _at(words, wanted)
            if not denied and _said(words, clauses, first)
        ]:
            first, last = found[0]
            del words[first : last + 1], clauses[first : last + 1]


def relation_verdict(
    pack_id: str, concept_id: str, graded: list[ConceptGrade], tokens: list[Token], text: str
) -> Verdict | None:
    """Match ordered roles in one sentence. None: no rule decides, so key terms do.

    Where phrases overlap, the longest one is read: "resistance goes up, current goes down" holds
    "up current", but says more than that.
    """
    key = f"{pack_id}/{concept_id}"
    rule = _rules().get(key)
    if not rule:
        return None
    sentences, false = _sentences(key, graded, tokens, text)
    said = against = False
    # Pieces named in an earlier sentence, which a later one can point back at.
    pieces = False
    for sentence, (words, clauses) in sentences.items():
        _hold(rule, words, clauses)
        if (
            pieces
            and words
            and (words[0] in BACK or words[0] in NUMBERS)
            and sentence not in false
            and _named_again(key, words)
        ):
            return "against"
        found = [
            (first, last, right, denied or sentence in false or not _said(words, clauses, first))
            for phrase, right in _phrases(key)
            for first, last, denied in _at(words, phrase)
        ]
        # A qualified denial can precede a correction in the same sentence.
        # A separate denial still needs resolving, even after an earlier valid sentence.
        affirmed = rejected = False
        for first, last, right, denied in found:
            if any(a <= first and last <= b and b - a > last - first for a, b, *_ in found):
                continue
            if not right and not denied:
                return "against"
            if right:
                affirmed, rejected = affirmed or not denied, rejected or denied
        said |= affirmed
        against |= rejected and not affirmed
        # A stated product is evidence too. An otherwise valid verb cannot override it.
        if "products" in rule:
            for i, word in enumerate(words):
                if word in RELATIVE:
                    break
                slot = word == "into" or (word == "to" and i and words[i - 1] == "convert")
                # Not about this step's products: "glucose + oxygen -> ATP" sums up the whole
                # process, "the pyruvate moves into the mitochondria" is the next step.
                elsewhere = any(w in rule.get("elsewhere", []) for w in words[:i])
                if slot and not elsewhere and _said(words, clauses, i):
                    if not _products(key, words, clauses, i):
                        return "against"
                    # "…into two molecules, and they are oxygen" names the pieces again.
                    back = next((j for j in range(i + 1, len(words)) if words[j] in BACK), None)
                    if back is not None and _named_again(key, words[back:]):
                        return "against"
                    pieces = True
    if rule.get("list"):
        # "Which two things…?" is answered by naming them; the rule only catches an answer that
        # goes against the idea ("glucose and oxygen come out"), and key terms decide the rest.
        return "against" if against else None
    if against:
        return "against"
    return "said" if said else "absent"


def names_answer(pack_id: str, concept_id: str) -> bool:
    """The question is answered by naming things ("Which branch makes the laws?"), so a short
    list of the right key terms is a whole answer."""
    return bool(_rules().get(f"{pack_id}/{concept_id}", {}).get("list"))


def short_answer(pack_id: str, concept_id: str) -> bool:
    """One word can answer the question: a name, a place, a direction or an action ("Where…?",
    "What happens to the current?", "What do the courts do with the laws?")."""
    rule = _rules().get(f"{pack_id}/{concept_id}", {})
    return bool(rule.get("list") or rule.get("short"))


def short_sentence(pack_id: str, concept_id: str, word: str) -> str | None:
    """The sentence a one-word answer stands for: "interpret" is "The courts interpret the
    laws." None when the word is read on its own ("veto")."""
    template = _rules().get(f"{pack_id}/{concept_id}", {}).get("short")
    return template.replace("{}", word) if isinstance(template, str) else None


def answers_relation(
    pack_id: str, concept_id: str, graded: list[ConceptGrade], tokens: list[Token], text: str
) -> bool | None:
    """Whether the answer states the idea's relation. None delegates to the generic grader."""
    verdict = relation_verdict(pack_id, concept_id, graded, tokens, text)
    return None if verdict is None else verdict == "said"
