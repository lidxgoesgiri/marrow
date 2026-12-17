"""Grade a recall against a study pack's answer key.

The strict baseline and Marrow share this code; only the word matching differs:
- rigid: the answer key's exact English forms (term or alias, plural ignored),
  the way a strict auto-grader works;
- marrow: also OCR noise, Indonesian or Spanish words, sound-alike spellings and typos.
Marrow accepts everything rigid accepts, so it can never score lower.

Mirrored line by line in the offline TypeScript engine; keep the order of
operations identical so both produce the same numbers.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass, replace
from typing import Literal

from app.audit.model import AntiGamingFlag
from app.normalize.bilingual import INDONESIAN_ONLY, translate
from app.normalize.compare import Reason, classify
from app.normalize.editdist import osa_distance
from app.normalize.tokenizer import (
    INDONESIAN,
    Token,
    content_tokens,
    fold,
    sentence_spans,
    stem,
    term_key,
    tokenize,
)
from app.study.model import CausalLink, ConceptNode, KeyTerm, StudyPack

Mode = Literal["rigid", "marrow"]

RANK = {
    "exact": 0,
    "ocr_noise_fix": 1,
    "bilingual_codeswitch": 2,
    "phonetic_match": 3,
    "edit_distance": 4,
}

CAUSAL_WORDS = frozenset(
    [
        "because",
        "so",
        "therefore",
        "then",
        "if",
        "when",
        "make",
        "makes",
        "made",
        "produce",
        "produces",
        "produced",
        "create",
        "creates",
        "release",
        "releases",
        "give",
        "gives",
        "cause",
        "causes",
        "lead",
        "leads",
        "turn",
        "turns",
        "become",
        "becomes",
        "push",
        "pushes",
        "drive",
        "drives",
        "allow",
        "allows",
        "stop",
        "stops",
        "prevent",
        "prevents",
        "result",
        "results",
        "limit",
        "limits",
        "keep",
        "keeps",
    ]
)
CAUSAL_SYMBOLS = ("->", "→", "=>", "=")
ARROWS = re.compile("->|→|=>")
# Words before a passive verb: "is slowed by" names the doer after the verb.
PASSIVE = frozenset("is are was were be been being get gets got gotten getting".split())
# The cause comes first ("glucose and oxygen turn into ATP"), unless one of these names it
# after the effect: "ATP is made from glucose".
BACKWARD = frozenset("because from by since karena dari oleh porque por".split())
# Marks that relate ideas in note form ("glucose + o2 -> atp"); each counts like a joining word.
# Longest first, so "=>" is one mark and not "=" plus ">".
RELATION_MARKS = re.compile(
    "|".join(map(re.escape, sorted((*CAUSAL_SYMBOLS, "+", ":"), key=len, reverse=True)))
)
# Words and marks that only join listed items: "glucose and oxygen and ATP", "glucose + oxygen".
LIST_JOINS = frozenset("and dan y e or atau o u plus".split())
LIST_MARKS = ("+", ":")
# Articles and possessives add no explanation: "the glucose the oxygen" is still a list.
ARTICLES = frozenset(
    "a an the this these those my your our their his her its some any si sang para "
    "el la los las un una unos unas su sus".split()
)
# Indonesian function words that Spanish does not share: they mark an Indonesian sentence.
INDONESIAN_GLUE = INDONESIAN - {"para", "si", "ya"}
# Lowest common multiple of 1..6, the most key terms a concept can have.
TERM_LCM = 60
COPY_RATIO = 0.8
# Four-word runs shared with the lesson that mark a paste, even padded or cut into pieces.
COPY_RUNS = 25

# Direction words as stems, with the Indonesian and Spanish ones learners mix in.
UP = frozenset(
    "increase increased increasing up more higher rise rising grow growing bigger larger greater "
    "faster stronger "
    "naik bertambah meningkat sube aumenta mayor".split()
)
DOWN = frozenset(
    "decrease decreased decreasing down less lower drop dropping fall falling smaller fewer reduce "
    "reduced slower weaker "
    "turun berkurang menurun baja disminuye menos menor".split()
)
# "t" is what the tokenizer leaves of "doesn't" and "isn't".
NEGATIONS = frozenset(
    "not no never cannot without t wrong false incorrect tidak bukan tak nggak gak salah nunca "
    "nobody nothing none neither nor".split()
)
# "Voltage is not the push" does not state the push: a key term right after one of these
# earns nothing. Kept narrow ("no" and "without" often start a true statement).
DENIALS = frozenset("not never t tidak bukan tak nggak gak nunca".split())
# Other words allowed between two words of a misconception: "glucose and oxygen come out".
MISCONCEPTION_GAP = 2
NUMBERS = {
    word: value
    for value, words in enumerate(
        (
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
        ),
        start=1,
    )
    for word in words.split()
}
# "One" is as often a pronoun as a number: it only counts right before a unit or a key term.
ONES = frozenset(["one", "satu"])
UNITS = frozenset(["molecule", "molekul"])
# "Six-carbon glucose" counts atoms, not the thing the idea is about.
NOT_A_COUNT = frozenset(["carbon", "karbon"])
# How far a number may stand before the key term it counts: "six molecules of pyruvate".
COUNT_REACH = 3
# A sentence that says the learner does not know states nothing, whatever terms it names.
UNSURE = (
    "do not know",
    "don t know",
    "dont know",
    "no idea",
    "not sure",
    "unsure",
    "forgot",
    "forget",
    "idk",
    "tidak tahu",
    "nggak tahu",
    "gak tahu",
    "ga tahu",
    "tak tahu",
    "belum tahu",
    "kurang tahu",
    "lupa",
    "no se",
    "no lo se",
)
# A denial this close before an accepted word undoes it: "does not get broken".
ACCEPT_REACH = 3
# How far before a misconception, a count or a direction word a negation still reaches.
NEGATION_REACH = 3
# How close a direction word stands to the key term it is about, in one clause.
DIRECTION_REACH = 3

TOO_SHORT_CAP = 15
KEYWORD_LIST_CAP = 50


@dataclass(frozen=True, slots=True)
class Hit:
    key_term: str  # answer-key term this counts for
    form: str  # the form that matched: the term or one of its aliases
    surface: str  # learner text exactly as written
    start: int
    end: int
    sentence: int
    reason: Reason


@dataclass(frozen=True, slots=True)
class ConceptGrade:
    concept: ConceptNode
    hits: tuple[Hit, ...]
    covered: tuple[str, ...]
    missing: tuple[str, ...]
    # Every clause about this idea denies one of its words: "glucose is never split
    # during glycolysis". False when another clause states the idea without a denial:
    # "resistance does not block the current, it reduces it".
    denied: bool = False

    @property
    def earned(self) -> float:
        return len(self.covered) / len(self.concept.key_terms)


@dataclass(frozen=True, slots=True)
class Grading:
    concepts: tuple[ConceptGrade, ...]
    links: tuple[str, ...]
    score: float  # weighted share of covered key terms, 0-100, not rounded


def _forms(key_term: KeyTerm) -> list[tuple[str, tuple[str, ...], str]]:
    """(phrase as written, its content-word stems, stems joined) for the term and each alias."""
    forms = []
    for phrase in (key_term.term, *key_term.aliases):
        stems = tuple(w.stem for w in content_tokens(tokenize(phrase)))
        forms.append((phrase, stems, "".join(stems)))
    return forms


def _lemmas(stem: str) -> set[str]:
    """The word and the base forms an -ing, -ed or -ies ending can come from: "making" and
    "makes" both give "make", "carried" and "carries" both give "carry"."""
    forms = {stem}
    if stem.endswith("ie") and len(stem) >= 5:  # stem() leaves "carrie" of "carries"
        forms.add(stem[:-2] + "y")
    for ending in ("ing", "ed"):
        base = stem.removesuffix(ending)
        if base != stem and len(base) >= 3:
            forms |= {base, base + "e"}
            if base[-1] == base[-2]:  # "splitting", "stopped"
                forms.add(base[:-1])
            if base.endswith("i"):  # "carried"
                forms.add(base[:-1] + "y")
    return forms


def _same(learner: str, target: str) -> bool:
    """The same word, or the same word with another ending: both graders accept "passing laws"
    for "passes laws", as they accept a plural."""
    return learner == target or not _lemmas(learner).isdisjoint(_lemmas(target))


def _word(
    learner: str, target: str, translated: str | None, known: frozenset[str]
) -> Reason | None:
    if _same(learner, target):
        return "exact"
    reason = classify(learner, target, translated)
    # A word the lesson itself uses is spelled right: "every" is not a typo of "energy".
    if reason in ("phonetic_match", "edit_distance") and learner in known:
        return None
    return reason


def _match(
    window: list[Token],
    english: list[str | None],
    stems: tuple[str, ...],
    joined: str,
    mode: Mode,
    known: frozenset[str],
) -> Reason | None:
    if len(window) == len(stems):
        if mode == "rigid":
            same = all(_same(w.stem, s) for w, s in zip(window, stems, strict=True))
            return "exact" if same else None
        # Word by word, so a two-word term needs both words: "powerful" alone is not "too powerful".
        reasons = [
            _word(w.stem, s, e, known) for w, s, e in zip(window, stems, english, strict=True)
        ]
        return max(reasons, key=lambda r: RANK[r]) if all(reasons) else None
    # One word more or less than the key: a split or merged word ("mito chondria",
    # "carbondioxide", Spanish "dioxido" for carbon dioxide). Only a one-letter slip is forgiven.
    if len(window) == 1 and english[0] == joined:
        return "bilingual_codeswitch"
    learner = "".join(w.stem for w in window)
    if abs(len(learner) - len(joined)) > 2:
        return None
    if learner == joined:
        return "edit_distance"  # only the spacing differs
    if classify(learner, joined) == "ocr_noise_fix":
        return "ocr_noise_fix"
    if len(joined) >= 6 and osa_distance(learner, joined, 1) <= 1:
        return "edit_distance"
    return None


def _find(
    key_term: KeyTerm,
    words: list[Token],
    english: list[str | None],
    text: str,
    mode: Mode,
    known: frozenset[str],
) -> list[Hit]:
    forms = _forms(key_term)
    hits: list[Hit] = []
    i = 0
    while i < len(words):
        best = None
        for phrase, stems, joined in forms:
            size = len(stems)
            widths = (size,) if mode == "rigid" else (size, size + 1, size - 1)
            for width in widths:
                if width < 1 or i + width > len(words):
                    continue
                window = words[i : i + width]
                if window[0].sentence != window[-1].sentence:
                    continue
                reason = _match(window, english[i : i + width], stems, joined, mode, known)
                if reason and (best is None or RANK[reason] < RANK[best[0]]):
                    best = (reason, phrase, window)
        if best is None:
            i += 1
            continue
        reason, phrase, window = best
        start, end = window[0].start, window[-1].end
        hits.append(
            Hit(key_term.term, phrase, text[start:end], start, end, window[0].sentence, reason)
        )
        i += len(window)
    return hits


def _has_connector(link: CausalLink, sentence: str, tokens: list[Token]) -> bool:
    if any(symbol in sentence for symbol in CAUSAL_SYMBOLS):
        return True
    words = {t.norm for t in tokens} | {t.stem for t in tokens}
    words |= {english for t in tokens if (english := translate(t.norm))}
    if words & CAUSAL_WORDS:
        return True
    folded = fold(sentence)
    for connector in map(fold, link.connectors):
        if " " in connector:
            if re.search(rf"\b{re.escape(connector)}\b", folded):
                return True
        elif connector in words:
            return True
    return False


def _explains(
    link: CausalLink, graded: dict[str, ConceptGrade], text: str, tokens: list[Token]
) -> bool:
    # One pass per side, then one connector check per sentence: linear in the number of
    # hits, so a long repetitive recall cannot turn this into a pairwise loop.
    effect_spans: dict[int, set[tuple[int, int]]] = {}
    last_effect: dict[int, int] = {}
    for effect in graded[link.effect_concept_id].hits:
        effect_spans.setdefault(effect.sentence, set()).add((effect.start, effect.end))
        last_effect[effect.sentence] = max(effect.start, last_effect.get(effect.sentence, -1))
    causes = graded[link.cause_concept_id].hits
    candidates = {
        cause.sentence
        for cause in causes
        if effect_spans.get(cause.sentence, set()) - {(cause.start, cause.end)}
    }
    forward = {
        cause.sentence for cause in causes if cause.start < last_effect.get(cause.sentence, -1)
    }
    if not candidates:
        return False
    spans = sentence_spans(text)
    by_sentence: dict[int, list[Token]] = {}
    for token in tokens:
        by_sentence.setdefault(token.sentence, []).append(token)
    for index in sorted(candidates):
        if index not in forward and not any(t.norm in BACKWARD for t in by_sentence[index]):
            continue
        start, end = spans[index]
        if _has_connector(link, text[start:end], by_sentence[index]):
            return True
    return False


def grade(pack: StudyPack, text: str, tokens: list[Token], mode: Mode) -> Grading:
    words = content_tokens(tokens)
    indonesian = {t.sentence for t in tokens if t.norm in INDONESIAN_GLUE}
    english: list[str | None] = [
        term_key(found)
        if mode == "marrow"
        and (
            found := translate(w.norm)
            or (INDONESIAN_ONLY.get(w.norm) if w.sentence in indonesian else None)
        )
        else None
        for w in words
    ]
    known = frozenset(t.stem for piece in lesson_pieces(pack) for t in tokenize(piece))
    denied = _denied(tokens)
    clause = {t.start: t.clause for t in tokens}
    following = {
        a.end: b.start for a, b in zip(tokens, tokens[1:], strict=False) if a.sentence == b.sentence
    }
    said_no: dict[int, set[str]] = {}
    for token in denied.values():
        if token.stem in UP or token.stem in DOWN:
            continue  # "not smaller, it is bigger" turns a direction round; reversed_ideas reads it
        stems = said_no.setdefault(token.clause, set())
        stems.add(token.stem)
        if found_word := translate(token.norm):
            stems.add(term_key(found_word))
    graded = []
    for concept in pack.concepts:
        hits: list[Hit] = []
        covered: list[str] = []
        missing: list[str] = []
        own: set[str] = set()
        numbers: set[str] = set()
        by_term: dict[str, list[Hit]] = {}
        for key_term in concept.key_terms:
            for phrase, stems, _ in _forms(key_term):
                own.update(stems)
                if all(_number(word) is not None for word in stems):
                    numbers.add(phrase)
            by_term[key_term.term] = [
                h
                for h in _find(key_term, words, english, text, mode, known)
                if h.start not in denied
            ]
        for key_term in concept.key_terms:
            others = [o for term, found in by_term.items() if term != key_term.term for o in found]
            # A number names nothing alone: it needs another key term of the idea in its
            # sentence, right after it when misspelled ("thre branches", not "Trees have
            # branches"). "I have three cats" is not about three branches.
            found = [
                h
                for h in by_term[key_term.term]
                if h.form not in numbers
                or (
                    any(o.start == following.get(h.end) for o in others)
                    if h.reason in ("phonetic_match", "edit_distance")
                    else any(o.sentence == h.sentence for o in others)
                )
            ]
            hits.extend(found)
            (covered if found else missing).append(key_term.term)
        hits.sort(key=lambda h: h.start)
        refused = {at for at, stems in said_no.items() if stems & own}
        graded.append(
            ConceptGrade(
                concept,
                tuple(hits),
                tuple(covered),
                tuple(missing),
                bool(hits) and all(clause[h.start] in refused for h in hits),
            )
        )
    score = weighted_percent(
        (g.concept.weight, len(g.covered), len(g.concept.key_terms)) for g in graded
    )
    by_id = {g.concept.id: g for g in graded}
    links = tuple(link.id for link in pack.causal_links if _explains(link, by_id, text, tokens))
    return Grading(tuple(graded), links, score)


def _denied(tokens: list[Token]) -> dict[int, Token]:
    """Words that directly follow a denial, articles aside, by where they start: "not the push"."""
    denied: dict[int, Token] = {}
    before: Token | None = None
    for token in tokens:
        if before and before.sentence == token.sentence and before.norm in DENIALS:
            denied[token.start] = token
        if token.norm not in ARTICLES:
            before = token
    return denied


def _starts(want: list[str], have: list[str]) -> list[tuple[int, int]]:
    """Where `want` begins and ends inside `have`: in order, at most MISCONCEPTION_GAP words
    between."""
    found = []
    for first in (i for i, word in enumerate(have) if word == want[0]):
        at = first
        for word in want[1:]:
            reach = range(at + 1, min(at + 2 + MISCONCEPTION_GAP, len(have)))
            at = next((j for j in reach if have[j] == word), -1)
            if at < 0:
                break
        else:
            found.append((first, at))
    return found


def _negated(words: list[Token], first: int, last: int) -> bool:
    """A negation among words[first..last] or up to NEGATION_REACH words before them, in the
    same clause: "I am not joking, glycolysis makes glucose" still says glycolysis makes it."""
    start = first
    while (
        start > 0
        and first - start < NEGATION_REACH
        and words[start - 1].clause == words[first].clause
    ):
        start -= 1
    return any(t.norm in NEGATIONS for t in words[start : last + 1])


def _number(stem: str) -> int | None:
    if stem.isascii() and stem.isdigit() and len(stem) <= 3:
        return int(stem)
    return NUMBERS.get(stem)


def unsure_sentences(tokens: list[Token]) -> set[int]:
    """Sentences in which the learner says they do not know."""
    norms: dict[int, list[str]] = {}
    for token in tokens:
        norms.setdefault(token.sentence, []).append(token.norm)
    return {
        sentence
        for sentence, words in norms.items()
        if any(f" {phrase} " in f" {' '.join(words)} " for phrase in UNSURE)
    }


def answers_question(concept: ConceptNode, found: ConceptGrade, tokens: list[Token]) -> bool | None:
    """Whether the answer says what the idea's question asks for. None: the lesson has no list.

    A key term matched under one of the accepted forms counts, however it was spelled.
    """
    accepts = concept.micro_check.accepts
    if not accepts:
        return None
    if any(hit.form in accepts for hit in found.hits):
        return True
    sentences: dict[int, list[Token]] = {}
    for token in tokens:
        sentences.setdefault(token.sentence, []).append(token)
    for phrase in accepts:
        want = [t.stem for t in tokenize(phrase)]
        for words in sentences.values():
            for start, _ in _starts(want, [t.stem for t in words]):
                before = words[max(0, start - ACCEPT_REACH) : start]
                if not any(t.norm in DENIALS or t.norm == "cannot" for t in before):
                    return True
    return False


def misstated(
    pack: StudyPack, text: str, tokens: list[Token], graded: Iterable[ConceptGrade]
) -> set[str]:
    """Ideas the recall contradicts with one of the lesson's listed misconceptions.

    A negation in or just before the misconception leaves it alone: "the president does not
    make laws" is right.
    """
    sentences: dict[int, list[Token]] = {}
    for token in tokens:
        sentences.setdefault(token.sentence, []).append(token)
    stated = [(words, [t.stem for t in words]) for words in sentences.values()]
    # A misspelled or translated key term, read as the word the grader took it for: "gluksa"
    # is glucose. Not right after "is" or "got": "the curent is slowd by resistance" stays passive.
    read_as: dict[int, tuple[int, list[str]]] = {}
    for g in graded:
        for hit in g.hits:
            if hit.reason != "exact":
                form = [t.stem for t in content_tokens(tokenize(hit.form))]
                read_as.setdefault(hit.start, (hit.end, form))
    # Also compare in English, and product phrases without the unit in "two molecules of ...",
    # once as written and once with those key terms read. An arrow reads as "into":
    # "co2 + watr -> gluksa". Keep the original words for counts and lesson-specific phrases.
    candidates = list(stated)
    for words, _ in stated:
        english: tuple[list[Token], list[str]] = ([], [])
        read: tuple[list[Token], list[str]] = ([], [])
        inside = -1
        for i, t in enumerate(words):
            if i and ARROWS.search(text[words[i - 1].end : t.start]):
                for kept, said in (english, read):
                    kept.append(t)
                    said.append("into")
            if t.stem in UNITS:
                continue
            # "karbondioksida" is two English words: "carbon dioxide".
            written = "into" if t.stem in {"jadi", "menjadi"} else translate(t.norm) or t.stem
            plain = [stem(word) for word in written.split()]
            heard = plain
            if t.start in read_as and not (i and words[i - 1].norm in PASSIVE):
                inside, heard = read_as[t.start]
            elif t.start < inside:
                heard = []
            for (kept, said), stems in ((english, plain), (read, heard)):
                kept.extend([t] * len(stems))
                said.extend(stems)
        candidates += [english, read]
    found = set()
    for concept in pack.concepts:
        for phrase in concept.misconceptions:
            want = [t.stem for t in tokenize(phrase)]
            if want and any(
                not _negated(words, first, last)
                for words, have in candidates
                for first, last in _starts(want, have)
            ):
                found.add(concept.id)
        if not concept.counts:
            continue
        # A wrong number right in front of one of the idea's words: "six molecules of pyruvate".
        own = {
            stems[0]
            for key_term in concept.key_terms
            for _, stems, _ in _forms(key_term)
            if len(stems) == 1
        }
        for words, have in stated:
            for i, word in enumerate(have):
                value = _number(word)
                after = have[i + 1 : i + 1 + COUNT_REACH]
                if value is None or value in concept.counts or not after:
                    continue
                if word in ONES and after[0] not in own | UNITS:
                    continue
                if after[0] not in NOT_A_COUNT and own & set(after) and not _negated(words, i, i):
                    found.add(concept.id)
    return found


def lesson_pieces(pack: StudyPack) -> list[str]:
    return [pack.title, pack.source_text] + [
        text
        for c in pack.concepts
        for text in (c.label, c.plain_definition, c.micro_check.prompt, c.micro_check.plain_hint)
    ]


def reversed_ideas(graded: Iterable[ConceptGrade], tokens: list[Token]) -> set[str]:
    """Ideas the recall states backwards: "more resistance, more current".

    Only fires when the idea's direction word (say "decreases") is absent and one sentence
    holds all its other key terms and two opposite direction words with a key term between
    them ("more and more resistance" is one side, not two). Any word of the expected
    direction, a negation, or a key term of another idea among the two sides ("voltage up,
    resistance the same, current up" is correct) clears the sentence.
    The mirror case, "less resistance, less current", fires the same way when the first
    direction word comes before the key terms ("resistance lowers the current, so it is
    smaller" is correct and starts with a key term).
    A cautious rule: it misses some reversals rather than accuse a correct answer.
    """
    graded = list(graded)
    by_sentence: dict[int, list[Token]] = {}
    for token in tokens:
        by_sentence.setdefault(token.sentence, []).append(token)
    mentioned: dict[int, list[Hit]] = {}
    for g in graded:
        for hit in g.hits:
            mentioned.setdefault(hit.sentence, []).append(hit)
    found = set()
    for g in graded:
        for key_term in g.concept.key_terms:
            stems = [w.stem for w in content_tokens(tokenize(key_term.term))]
            if len(stems) != 1:
                continue
            opposite = UP if stems[0] in DOWN else DOWN if stems[0] in UP else None
            expected = DOWN if opposite is UP else UP
            own = {kt.term for kt in g.concept.key_terms}
            others = own - {key_term.term}
            if opposite is None or not others:
                continue
            seen: dict[int, set[str]] = {}
            for hit in g.hits:
                seen.setdefault(hit.sentence, set()).add(hit.key_term)
            for sentence, terms in seen.items():
                words = by_sentence.get(sentence, [])
                starts = [
                    h.start
                    for h in g.hits
                    if h.sentence == sentence and h.key_term != key_term.term
                ]
                index = {t.start: i for i, t in enumerate(words)}
                near = [index[start] for start in starts if start in index]
                for same, other in ((opposite, expected), (expected, opposite)):
                    mirror = same is expected
                    if not mirror and key_term.term in g.covered:
                        continue
                    # A direction word is about a key term next to it: in "smaller resistance,
                    # there is less opposition to the current" the "less" is about opposition.
                    at = [
                        i
                        for i, t in enumerate(words)
                        if t.stem in same
                        and any(
                            abs(i - j) <= DIRECTION_REACH and words[j].clause == t.clause
                            for j in near
                        )
                    ]
                    marks = [words[i].start for i in at]
                    cleared = any(_negated(words, i, i) for i in at) or any(
                        t.stem in other for t in words
                    )
                    two_sides = bool(marks) and any(marks[0] < s < marks[-1] for s in starts)
                    if mirror and two_sides and marks[0] > min(starts):
                        continue
                    # A term of another idea only counts before the last direction word, where
                    # it can be one of the two sides. "…because voltage pushes" after the claim
                    # does not.
                    outside = two_sides and any(
                        h.key_term not in own and h.start < marks[-1] for h in mentioned[sentence]
                    )
                    if terms >= others and not outside and not cleared and two_sides:
                        found.add(g.concept.id)
    return found


def without(grading: Grading, concept_ids: set[str]) -> Grading:
    """The same grading with no credit for the given ideas."""
    if not concept_ids:
        return grading
    concepts = tuple(
        replace(g, hits=(), covered=(), missing=tuple(kt.term for kt in g.concept.key_terms))
        if g.concept.id in concept_ids
        else g
        for g in grading.concepts
    )
    score = weighted_percent(
        (g.concept.weight, len(g.covered), len(g.concept.key_terms)) for g in concepts
    )
    return Grading(concepts, grading.links, score)


def weighted_percent(parts: Iterable[tuple[int, int, int]]) -> float:
    """100 x the weighted share of covered key terms, from (weight, covered, total) per concept.

    Integers and a single division, so the offline TypeScript engine gets the identical float
    whatever summation it uses (Python's sum() of floats is compensated; a JS loop is not).
    """
    numerator = denominator = 0
    for weight, covered, total in parts:
        numerator += weight * covered * (TERM_LCM // total)
        denominator += weight * TERM_LCM
    return 100 * numerator / denominator


def _runs(norms: list[str]) -> list[tuple[str, ...]]:
    return [tuple(norms[i : i + 4]) for i in range(len(norms) - 3)]


def _shingles(tokens: list[Token]) -> list[tuple[str, ...]]:
    """Runs of four words inside one sentence, so pasted pieces from different
    places in the lesson are caught as easily as one long paste."""
    runs: dict[int, list[str]] = {}
    for token in tokens:
        runs.setdefault(token.sentence, []).append(token.norm)
    return [tuple(n[i : i + 4]) for n in runs.values() for i in range(len(n) - 3)]


def copied_from_lesson(pack: StudyPack, tokens: list[Token], min_tokens: int = 12) -> bool:
    """Mostly the lesson's own words, or many long runs of them.

    A sentence that is one of the key-idea labels does not count: the app shows the labels to
    be remembered, so saying them back is the goal, even where the lesson uses the same words.
    """
    labels = {tuple(t.norm for t in tokenize(c.label)) for c in pack.concepts}
    sentences: dict[int, list[str]] = {}
    for token in tokens:
        sentences.setdefault(token.sentence, []).append(token.norm)
    tokens = [t for t in tokens if tuple(sentences[t.sentence]) not in labels]
    if len(tokens) < min_tokens:
        return False
    pieces = [[t.norm for t in tokenize(piece)] for piece in lesson_pieces(pack)]
    known = {run for norms in pieces for run in _runs(norms)}
    mine = _shingles(tokens)
    if mine and sum(s in known for s in mine) / len(mine) >= COPY_RATIO:
        return True
    # Pasted text padded with junk or filler words, or cut into short pieces, still repeats the
    # lesson's runs once the words the lesson never uses are left out.
    lesson = {norm for norms in pieces for norm in norms}
    kept = [t.norm for t in tokens if t.norm in lesson]
    return sum(run in known for run in _runs(kept)) >= COPY_RUNS


def _keyword_list(
    text: str, tokens: list[Token], words: list[Token], spans: list[tuple[int, int]]
) -> bool:
    if not tokens:
        return False
    # Share of joining words and relation marks in everything written: one "Notes:" in front
    # of a list of terms does not turn the list into an explanation.
    # Direction words state a relationship too: "resistance goes up, current goes down".
    marks = RELATION_MARKS.findall(text)
    # So do cause-and-effect verbs, in any language: "makes the laws", "DPR membuat".
    glue = [
        t
        for t in tokens
        if (t.stop and t.norm not in ARTICLES)
        or t.norm in UP
        or t.norm in DOWN
        or t.norm in CAUSAL_WORDS
        or translate(t.norm) in CAUSAL_WORDS
    ]
    listing = len(words) >= 5 and (len(marks) + len(glue)) / (len(tokens) + len(marks)) < 0.15
    repeating = len(tokens) > 12 and len({t.norm for t in tokens}) / len(tokens) < 0.35
    # Key terms joined only by "and" or "+" are a list too: "glucose and oxygen and ATP and ...".
    named = sum(any(start <= w.start < end for start, end in spans) for w in words)
    joined = (
        len(words) >= 5
        and 5 * named >= 4 * len(words)
        and all(mark in LIST_MARKS for mark in marks)
        and all(t.norm in LIST_JOINS for t in glue)
    )
    return listing or repeating or joined


def screen(
    pack: StudyPack, text: str, tokens: list[Token], spans: list[tuple[int, int]]
) -> tuple[list[AntiGamingFlag], int]:
    """Anti-gaming checks. The cap applies to both graders, so the comparison stays fair.

    `spans` are the (start, end) offsets of the key terms found.
    """
    words = content_tokens(tokens)
    flags: list[AntiGamingFlag] = []
    cap = 100
    if sum(len(w.norm) >= 2 for w in words) < 4:
        flags.append("too_short_to_verify")
        cap = min(cap, TOO_SHORT_CAP)
    # A copy earns nothing: the report blanks every idea it names.
    if copied_from_lesson(pack, tokens):
        flags.append("copied_from_lesson")
    # Text with no key term in it is not a list of key words; it already scores 0.
    if spans and _keyword_list(text, tokens, words, spans):
        flags.append("keyword_list_without_explanation")
        cap = min(cap, KEYWORD_LIST_CAP)
    return flags, cap
