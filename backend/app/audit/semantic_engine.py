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
from app.normalize.compare import Reason, classify, sounds_like
from app.normalize.editdist import osa_distance
from app.normalize.tokenizer import (
    INDONESIAN,
    STOPWORDS,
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
# Words that relate two things as "=" does: "Ohm's law says current equals voltage times ...".
RELATION_WORDS = frozenset("equals equal means mean says say berarti artinya".split())
# Words and marks that only join listed items: "glucose and oxygen and ATP", "glucose + oxygen".
LIST_JOINS = frozenset("and dan y e or atau o u plus".split())
LIST_MARKS = ("+", ":")
EMPTY_PREDICATES = {
    "are things",
    "is a thing",
    "are words",
    "is a word",
    "is a phrase",
    "exist",
    "are important",
    "is important",
    "matter",
    "matters",
    "are related",
    "is related",
    "are connected",
    "is connected",
    "are interesting",
    "is interesting",
}
# Words that only pad an empty predicate: "are all important too", "matter as well".
PADDING = frozenset("all too also really very both so as well just".split())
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
# Nearly every run from the lesson is a paste; so is most of the lesson text once padding is
# dropped. Recall that only stays close to the wording is capped instead.
PASTE_RATIO = 0.9
COVER_RATIO = 0.6

# Direction words as stems, with the Indonesian and Spanish ones learners mix in.
UP = frozenset(
    "increase increased increasing up more higher rise rising rose raise raised raising grow "
    "growing bigger larger greater faster stronger add adds added adding "
    "double doubled doubling twice "
    "naik bertambah meningkat sube aumenta mayor".split()
)
DOWN = frozenset(
    "decrease decreased decreasing down less lower lowered lowering drop dropping fall falling "
    "smaller fewer reduce reduced reducing slower weaker halve halved halving half "
    "turun berkurang menurun baja disminuye menos menor".split()
)
# Direction words read through a typo: "incrase" is "increase". Others only through a doubled or
# dropped letter ("upp", "biger"): "going" is one letter from "growing", "later" from "larger".
TYPO_DIRECTIONS = (
    "increase increased increasing decrease decreased decreasing meningkat menurun bertambah "
    "berkurang"
).split()
# "t" is what the tokenizer leaves of "doesn't" and "isn't".
NEGATIONS = frozenset(
    "not no never cannot without t wrong false incorrect tidak bukan tak nggak gak salah nunca "
    "nobody nothing none neither nor".split()
)
# "Voltage is not the push" does not state the push: the word right after one of these is
# what the learner denies. Kept narrow ("no" and "without" often start a true statement).
DENIALS = frozenset("not never t tidak bukan tak nggak gak nunca".split())
# Words that take back the rest of their clause: "glucose does not go into the cell",
# "no glucose goes in". "Without" is not one: "without checks, a branch gets too powerful".
NEGATORS = DENIALS | frozenset("cannot no nothing none nobody neither nor".split())
# Two words that deny what follows them, as "not" does: "used up rather than stored".
RATHER = frozenset([("rather", "than"), ("instead", "of")])
# A joining word starts a new statement inside a clause: "does not make laws but interprets
# them", "Congress makes laws and the president carries them out".
JOINS = frozenset(
    "and but so because which that who where when while then instead dan tapi tetapi namun "
    "sehingga karena yang y pero porque que".split()
)
# Words that open a sentence by pointing back at the one before: "It is stored as ATP."
REFERS = frozenset(
    "it its they them their this these those that ini itu dia ia mereka ella ellos ellas esto "
    "eso".split()
)
# Words by which a sentence adds to the one before: "Oxygen is also taken in."
ALSO = frozenset("also juga tambien".split())
# Other words allowed between two words of a misconception: "glucose and oxygen come out".
MISCONCEPTION_GAP = 2
# A misconception does not reach across one of these: "what the cell takes in, while carbon
# dioxide and water are the waste" takes in no carbon dioxide.
CONTRAST = frozenset("while whereas but although though sedangkan tapi tetapi namun pero".split())
# Words that open a new condition after a comma: "…, kalau hambatan naik".
CONDITIONS = frozenset("if when whenever because kalau jika apabila ketika karena cuando".split())
# "Make sure" is "ensure": "the courts make sure laws follow the constitution" does not say the
# courts make laws.
MAKE = frozenset("make makes made making".split())
SURE = frozenset(["sure", "certain"])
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
    "do not understand",
    "don t understand",
    "dont understand",
    "t understand",
    "not understand",
    "no clue",
    "no idea",
    "not sure",
    "not really sure",
    "unsure",
    "dunno",
    "donno",
    # Vague on purpose: "something about glucose", "they were in there somewhere".
    "something about",
    "something to do with",
    "kayaknya tentang",
    "sepertinya tentang",
    "in there somewhere",
    "somewhere in there",
    "i could not tell",
    "i couldn t tell",
    "i couldnt tell",
    "i cannot tell",
    "i can t tell",
    "i cant tell",
    # "I don't get how ..." (a question word follows, so "current does not get through" stays).
    "not get what",
    "not get how",
    "not get why",
    "t get what",
    "t get how",
    "t get why",
    "dont get what",
    "dont get how",
    "dont get why",
    # Saying the ideas cannot be explained, or only guessing: "they are confusing to me and I
    # cannot explain them", "…, I guess", "I really cannot say".
    "cannot explain",
    "can t explain",
    "cant explain",
    "could not explain",
    "couldn t explain",
    "confusing to me",
    "confuse me",
    "confuses me",
    "cannot say",
    "can t say",
    "cant say",
    "not certain",
    "i guess",
    "forgot",
    "forget",
    "forgotten",
    "idk",
    "not remember",
    "t remember",
    "cannot remember",
    "cant remember",
    "dont remember",
    "not recall",
    "t recall",
    "cannot recall",
    "cant recall",
    "dont recall",
    "tidak tahu",
    "nggak tahu",
    "gak tahu",
    "ga tahu",
    "tak tahu",
    "belum tahu",
    "kurang tahu",
    "tidak paham",
    "tidak mengerti",
    "belum paham",
    "kurang paham",
    "nggak ngerti",
    "gak ngerti",
    "tidak ingat",
    "nggak ingat",
    "gak ingat",
    "ga ingat",
    "tak ingat",
    "kurang ingat",
    "lupa",
    "no se",
    "no lo se",
    "no recuerdo",
    "no me acuerdo",
    "olvide",
    "ni idea",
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
    # The recall denies this idea: "glucose is never split during glycolysis". False when
    # another clause states the idea without a denial: "resistance does not block the
    # current, it reduces it".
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
    if (learner, target) == ("to", "too"):
        return "phonetic_match"  # only ever a "to" grade() let through, see _too_words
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
        # An "s" the stem cut off can be part of the sound: "glukows" is glucose.
        reasons = [
            _word(w.stem, s, e, known)
            or ("phonetic_match" if _word(w.norm, s, e, known) == "phonetic_match" else None)
            for w, s, e in zip(window, stems, english, strict=True)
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
                # A split or merged word is written in one place: in "laws and also makes" the
                # skipped words keep "laws" and "makes" from being "lawmakers".
                if width != size and any(
                    text[a.end : b.start].replace("-", "").strip()
                    for a, b in zip(window, window[1:], strict=False)
                ):
                    continue
                # A merged or split word only when no part matches alone: "I like glucose"
                # is the word "glucose", not a split spelling of it.
                if width > size and any(
                    _match(part, english[i + k : i + k + size], stems, joined, mode, known)
                    for k, part in ((0, window[:size]), (width - size, window[width - size :]))
                ):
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


def _negative(concept: ConceptNode) -> bool:
    """The idea is stated with a negation: "No branch becomes too powerful"."""
    return any(t.norm in NEGATIONS for t in tokenize(concept.label))


def _too_words(pack: StudyPack, tokens: list[Token], known: frozenset[str]) -> list[Token]:
    """Content words, plus each "to" or "two" that is "too" by sound: after a linking verb and right
    before a word that follows "too" in a key term ("no branch gets to powerful")."""
    follows = {
        stems[i + 1]
        for concept in pack.concepts
        for key_term in concept.key_terms
        for _, stems, _ in _forms(key_term)
        for i in range(len(stems) - 1)
        if stems[i] == "too"
    }

    def too(after: Token) -> bool:
        return any(_word(after.stem, word, None, known) for word in follows)

    words = []
    for i, token in enumerate(tokens):
        if token.norm in ("to", "two") and sounds_like(tokens, i, too) == "too":
            # Use the same phonetic match for both spellings, keeping the learner's text.
            words.append(replace(token, stem="to", stop=False))
        elif not token.stop:
            words.append(token)
    return words


def grade(pack: StudyPack, text: str, tokens: list[Token], mode: Mode) -> Grading:
    known = frozenset(t.stem for piece in lesson_pieces(pack) for t in tokenize(piece))
    words = content_tokens(tokens) if mode == "rigid" else _too_words(pack, tokens, known)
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
    found_by = {
        (concept.id, key_term.term): _find(key_term, words, english, text, mode, known)
        for concept in pack.concepts
        for key_term in concept.key_terms
    }
    # One misspelt word names one key term of an idea: "resistans" is resistance, not the
    # "resists" of "slows". A form two terms share, as in "V = I x R", counts for both.
    for concept in pack.concepts:
        spelled = {
            kt.term: [(h.start, h.end) for h in found_by[concept.id, kt.term] if h.form == kt.term]
            for kt in concept.key_terms
        }
        for kt in concept.key_terms:
            found_by[concept.id, kt.term] = [
                h
                for h in found_by[concept.id, kt.term]
                if h.form == kt.term
                or h.reason == "exact"
                or not any(
                    a < h.end and h.start < b
                    for other, spans in spelled.items()
                    if other != kt.term
                    for a, b in spans
                )
            ]
    # How many ideas use each key term: "current" belongs to most ideas of Ohm's law.
    uses: dict[str, int] = {}
    for concept in pack.concepts:
        for key_term in concept.key_terms:
            uses[key_term.term] = uses.get(key_term.term, 0) + 1
    reached, denied = _denied(tokens, {h.start for found in found_by.values() for h in found})
    clause = {t.start: t.clause for t in tokens}
    sentence_of = {t.clause: t.sentence for t in tokens}
    following = {
        a.end: b.start for a, b in zip(tokens, tokens[1:], strict=False) if a.sentence == b.sentence
    }
    said_no: dict[int, list[tuple[str, tuple[Token, ...]]]] = {}
    for token, subject in denied.values():
        if token.stem in UP or token.stem in DOWN:
            continue  # "not smaller, it is bigger" turns a direction round; reversed_ideas reads it
        stems = said_no.setdefault(token.clause, [])
        stems.append((token.stem, subject))
        if found_word := translate(token.norm):
            stems.append((term_key(found_word), subject))
    graded = []
    for concept in pack.concepts:
        hits: list[Hit] = []
        covered: list[str] = []
        missing: list[str] = []
        own: set[str] = set()
        numbers: set[str] = set()
        by_term: dict[str, list[Hit]] = {}
        # "No branch becomes too powerful" needs its negation; any other idea earns nothing
        # from what a negation takes back.
        stated_negatively = _negative(concept)
        taken_back = set() if stated_negatively else reached
        named: dict[int, set[str]] = {}  # the idea's key terms in each clause, negated or not
        term_starts: set[int] = set()  # where the idea's key terms start
        for key_term in concept.key_terms:
            for phrase, stems, _ in _forms(key_term):
                own.update(stems)
                if all(_number(word) is not None for word in stems):
                    numbers.add(phrase)
            found = found_by[concept.id, key_term.term]
            for h in found:
                named.setdefault(clause[h.start], set()).add(key_term.term)
                term_starts.add(h.start)
            by_term[key_term.term] = [h for h in found if h.start not in taken_back]
        # A clause denies the idea when the denied word is a key term ("voltage is not the
        # push"), or a word of its label in a clause that names all its key terms: "glucose and
        # oxygen do not go in". "More resistance does not mean more current" is right. A denial
        # whose statement names only other ideas' key terms before it is about them: "Congress
        # passes laws and the president does not make them".
        label = {t.stem for t in content_tokens(tokenize(concept.label))}
        refused = {
            at
            for at, stems in said_no.items()
            if not stated_negatively
            and any(
                _same(s, o)
                for s, subject in stems
                if not subject or any(t.start in term_starts or t.stem in own for t in subject)
                for o in (own | label if len(named.get(at, ())) == len(by_term) else own)
            )
        }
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
        # Denied with nothing left to credit only where the whole idea was named: "glucose is
        # never split during glycolysis in the cytoplasm", not "the president, not Congress".
        whole = any(len(named[at]) == len(by_term) for at in refused if at in named)
        # "Current is not a flow of charge" denies the idea even where "current" turns up in
        # other ideas' sentences. A clause with no denial still states it with a key term no
        # other idea uses, where it names two of its terms or corrects the denial in the same
        # sentence: "Resistance does not slow the current, it reduces it".
        corrected = {sentence_of[at] for at in refused}
        restated = any(
            clause[h.start] not in refused
            and uses[h.key_term] == 1
            and (
                len(named.get(clause[h.start], ())) >= min(2, len(by_term))
                or h.sentence in corrected
            )
            for h in hits
        )
        graded.append(
            ConceptGrade(
                concept,
                tuple(hits),
                tuple(covered),
                tuple(missing),
                (bool(hits) or whole)
                and (all(clause[h.start] in refused for h in hits) or (whole and not restated)),
            )
        )
    score = weighted_percent(
        (g.concept.weight, len(g.covered), len(g.concept.key_terms)) for g in graded
    )
    by_id = {g.concept.id: g for g in graded}
    links = tuple(link.id for link in pack.causal_links if _explains(link, by_id, text, tokens))
    return Grading(tuple(graded), links, score)


def rather_than(tokens: list[Token]) -> set[int]:
    """Where each "than" of "rather than" and "of" of "instead of" starts: it denies what follows."""
    return {
        b.start
        for a, b in zip(tokens, tokens[1:], strict=False)
        if a.sentence == b.sentence and (a.norm, b.norm) in RATHER
    }


def statements(tokens: list[Token]) -> list[int]:
    """A number per token for the statement it belongs to: its clause, cut again before each
    joining word. "Congress makes laws and the president carries them out" holds two."""
    ids: list[int] = []
    for i, token in enumerate(tokens):
        starts = i > 0 and (token.clause != tokens[i - 1].clause or token.norm in JOINS)
        ids.append(ids[-1] + starts if ids else 0)
    return ids


# A sentence that calls a claim false denies the claim: "It is false that the mitochondria
# release the energy", "It is not true that current is a flow of charge".
FALSE_WORDS = frozenset("false wrong untrue incorrect myth falso".split())
TRUE_WORDS = frozenset("true correct right case cierto verdad".split())
CLAIM_WORDS = frozenset(["that", "que"])
# "…, but that is wrong", "That is a myth.": the words that point back at the claim.
BACK_WORDS = frozenset("that this which it".split())


def _false_frame(tokens: list[Token], i: int) -> bool:
    """ "that is wrong", "this is not true", "which is a myth", ending its clause."""
    j = i + 1
    if j >= len(tokens) or tokens[j].norm not in {"is", "s", "was", "are", "were"}:
        return False
    j += 1
    negated = j < len(tokens) and tokens[j].norm in NEGATORS
    j += negated
    while j < len(tokens) and tokens[j].norm in {"a", "an", "the"}:
        j += 1
    if j >= len(tokens) or tokens[j].clause != tokens[i].clause:
        return False
    word = tokens[j].norm
    ends = j + 1 == len(tokens) or tokens[j + 1].clause != tokens[i].clause
    return ends and ((word in FALSE_WORDS and not negated) or (word in TRUE_WORDS and negated))


def _called_false(tokens: list[Token], parts: list[int]) -> set[int]:
    """The statements a sentence calls false: the "that …" after "is false" or "is not true", and
    what comes before "but that is wrong", or the sentence before "That is a myth."."""
    claims = set()
    for i, token in enumerate(tokens):
        if token.norm in BACK_WORDS and _false_frame(tokens, i):
            before = {
                parts[j]
                for j in range(i)
                if tokens[j].sentence == token.sentence and parts[j] != parts[i]
            }
            if not before and i and tokens[i - 1].sentence != token.sentence:
                before = {
                    parts[j] for j in range(i) if tokens[j].sentence == tokens[i - 1].sentence
                }
            claims |= before
            continue
        if token.norm not in CLAIM_WORDS or i < 1 or tokens[i - 1].clause != token.clause:
            continue
        word = tokens[i - 1].norm
        negated = any(
            t.norm in NEGATORS and t.clause == token.clause for t in tokens[max(0, i - 4) : i - 1]
        )
        if (word in FALSE_WORDS and not negated) or (word in TRUE_WORDS and negated):
            claims.add(parts[i])
    return claims


def _denied(
    tokens: list[Token], terms: set[int]
) -> tuple[set[int], dict[int, tuple[Token, tuple[Token, ...]]]]:
    """What negations reach, by where the words start: the rest of their statement ("do not
    go into the cell"), and the word that directly follows a denial, articles aside, which
    names what is denied ("not the push"), with the words its statement names before it
    where a key term starts (`terms`): its subject. No subject when the statement names the
    cause after the denial: "the current is not slowed by resistance" is about resistance."""
    reached: set[int] = set()
    denied: dict[int, tuple[Token, tuple[Token, ...]]] = {}
    before: Token | None = None
    taking_back = False
    subject: tuple[Token, ...] = ()
    parts = statements(tokens)
    backward = {parts[i]: i for i, t in enumerate(tokens) if t.norm in BACKWARD}
    rather = rather_than(tokens)
    claims = _called_false(tokens, parts)
    for i, token in enumerate(tokens):
        new = i > 0 and parts[i] != parts[i - 1]
        if new:
            subject = ()
        if parts[i] in claims:
            reached.add(token.start)
        # "Cells cannot live without glucose" says they need it: "without" turns it back.
        if new or token.norm == "without":
            taking_back = False
        elif taking_back:
            reached.add(token.start)
        taking_back = taking_back or token.norm in NEGATORS or token.start in rather
        if (
            before
            and before.sentence == token.sentence
            and (before.norm in DENIALS or before.start in rather)
        ):
            denied[token.start] = (token, () if backward.get(parts[i], -1) > i else subject)
        if token.start in terms:
            subject += (token,)
        if token.norm not in ARTICLES:
            before = token
    return reached | denied.keys(), denied


# A gap can swap the role: "make energy from glucose" does not mean "make glucose", and "the
# current, and voltage is the push" does not call the current the push.
ADJACENT = {"breathe in", "take in", "oxygen out", "make glucose", "build glucose", "current is"}


def _starts(want: list[str], have: list[str]) -> list[tuple[int, int]]:
    """Where `want` begins and ends inside `have`: in order, at most MISCONCEPTION_GAP words
    between."""
    found = []
    for first in (i for i, word in enumerate(have) if word == want[0]):
        at = first
        for word in want[1:]:
            gap = 0 if f"{have[at]} {word}" in ADJACENT else MISCONCEPTION_GAP
            reach = range(at + 1, min(at + 2 + gap, len(have)))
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


def _less(words: list[Token], have: list[str], first: int) -> bool:
    """A word of the down direction right before have[first], articles aside, in its clause."""
    at = first - 1
    while at >= 0 and words[at].norm in ARTICLES:
        at -= 1
    return at >= 0 and words[at].clause == words[first].clause and have[at] in DOWN


def _number(stem: str) -> int | None:
    if stem.isascii() and stem.isdigit() and len(stem) <= 3:
        return int(stem)
    return NUMBERS.get(stem)


def _single(word: str) -> str:
    """The word with each doubled letter written once: "upp" and "up", "biger" and "bigger"."""
    return re.sub(r"(.)\1+", r"\1", word)


SINGLE_DIRECTIONS = {_single(word): word for word in sorted(UP | DOWN, reverse=True)}


def steered(tokens: list[Token], graded: Iterable[ConceptGrade]) -> list[Token]:
    """Direction words read through a slip of spelling, so a misspelt reversal is still read:
    "more resistanse makes the current incrase", "the curent goes upp". A key term stays the
    key term it was read as."""
    terms = {hit.start for g in graded for hit in g.hits}
    read = []
    for token in tokens:
        word = None
        if not (
            token.stem in UP
            or token.stem in DOWN
            or token.stop
            or token.start in terms
            or len(token.norm) < 3
        ):
            word = SINGLE_DIRECTIONS.get(_single(token.norm)) or next(
                (
                    w
                    for w in TYPO_DIRECTIONS
                    if classify(token.norm, w) in ("edit_distance", "phonetic_match")
                ),
                None,
            )
        read.append(replace(token, stem=word) if word else token)
    return read


def unsure_words(tokens: list[Token], text: str) -> set[int]:
    """Where the words start of each sentence part in which the learner says they do not know.
    A contrast word ends the part: "I am not sure, but glucose goes in" says glucose goes in."""
    sentences: dict[int, list[Token]] = {}
    for token in tokens:
        sentences.setdefault(token.sentence, []).append(token)
    found: set[int] = set()
    spans = sentence_spans(text)
    for sentence, words in sentences.items():
        # A question supplies context, not evidence. Its answer starts a new sentence.
        if "?" in text[words[-1].end : spans[sentence][1]]:
            found.update(t.start for t in words)
            continue
        norms = [t.norm for t in words]
        cuts = [i for i, norm in enumerate(norms) if norm in CONTRAST]
        for phrase in map(str.split, UNSURE):
            for i in range(len(norms) - len(phrase) + 1):
                if norms[i : i + len(phrase)] == phrase:
                    start = max((cut for cut in cuts if cut <= i), default=0)
                    end = min((cut for cut in cuts if cut > i), default=len(words))
                    found.update(t.start for t in words[start:end])
    return found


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


# Read only explicit relations in a note. Require the same subject and both
# endpoints before calling a transformation backwards. Shared words (e.g.
# "water" on both sides) cannot identify either endpoint.
OPPOSITE = {"north": "south", "south": "north", "east": "west", "west": "east"}
TRANSFORMS = {
    "turns",
    "turn",
    "converts",
    "convert",
    "changes",
    "change",
    "transforms",
    "transform",
    "diubah",
    "berubah",
    "mengubah",
    "diolah",
    "mengolah",
}
# What a transformation ends in: "turns water into ice", "diubah menjadi glukosa".
INTO = frozenset(["into", "menjadi", "jadi"])
# Words a sentence turns on to name the two ends of a change.
PIVOTS = INTO | frozenset("from dari becomes become makes make to".split())


def _notes_reversed(definition: str, sentences: Iterable[list[Token]]) -> bool:
    source = tokenize(definition)
    if not source or any(t.norm in NEGATIONS for t in source):
        return False
    parts = [t.norm for t in source]
    candidates = [s for s in sentences if not any(t.norm in NEGATIONS for t in s)]
    for i, word in enumerate(parts):
        if word not in OPPOSITE or parts[i + 1 : i + 2] != ["of"]:
            continue
        subject, reference = content_tokens(source[:i]), content_tokens(source[i + 2 :])
        if not subject or not reference:
            return False
        # "A is north of B" and "North of B is A" share the same reference.
        for sentence in candidates:
            for j, token in enumerate(sentence):
                if token.norm != OPPOSITE[word]:
                    continue
                if j + 1 < len(sentence) and sentence[j + 1].norm == "of":
                    other = content_tokens(sentence[j + 2 :])
                    if (
                        other
                        and other[0].stem == reference[0].stem
                        and any(t.stem == subject[-1].stem for t in sentence)
                    ):
                        return True
                # "B has A to its south" keeps B as the reference.
                if j >= 2 and [t.norm for t in sentence[j - 2 : j]] == ["to", "its"]:
                    before = [t.stem for t in sentence[: j - 2]]
                    if (
                        reference[0].stem in before
                        and subject[-1].stem in before[before.index(reference[0].stem) + 1 :]
                    ):
                        return True
        return False

    verb = next((i for i, w in enumerate(parts) if w in TRANSFORMS), None)
    if verb is None:
        return False
    pivot = next((i for i in range(verb + 1, len(parts)) if parts[i] in INTO), None)
    if pivot is None:
        return False
    start = {t.stem for t in content_tokens(source[verb + 1 : pivot])}
    # "Karbon dioksida dan air diubah menjadi glukosa" names what changes before the verb.
    passive = not start
    if passive:
        start = {t.stem for t in content_tokens(source[:verb])}
    end = {t.stem for t in content_tokens(source[pivot + 1 :])}
    start, end = start - end, end - start
    # A sentence about such a change can open with either end: "glukosa diubah menjadi ...".
    opens = {parts[0]} | (start | end if passive else set())
    for sentence in candidates:
        if not any(t.norm in opens or t.stem in opens for t in sentence[:3]):
            continue
        for i, token in enumerate(sentence):
            if token.norm not in PIVOTS:
                continue
            left = {t.stem for t in sentence[:i]}
            right = {t.stem for t in sentence[i + 1 :]}
            if token.norm in ("from", "dari"):
                left, right = right, left
            if end & (left - right) and start & right and not start & (left - right):
                return True
    return False


# Words that block versus let something through: "valves prevent backflow" against "allow".
BLOCKING = frozenset(
    "prevent prevents prevented stop stops stopped block blocks blocked keep keeps kept "
    "hold holds held forbid forbids forbidden ban bans banned".split()
)
ALLOWING = frozenset(
    "allow allows allowed let lets permit permits permitted enable enables enabled".split()
)
# Which way something goes: "carry blood away from the heart" against "bring it back".
AWAY = frozenset("away out outward outwards".split())
BACK = frozenset("back toward towards inward inwards".split())
RISE = frozenset("up upward upwards rise rises rising rose".split())
SINK = frozenset("down downward downwards fall falls falling fell sink sinks sank sinking".split())
# Verbs and comparisons whose opposite says the reverse: "a resistor reduces the current".
PAIRS = (
    (
        "increase increases increased raise raises raised boost boosts boosted",
        "decrease decreases decreased reduce reduces reduced lower lowers lowered",
    ),
    ("push pushes pushed", "pull pulls pulled"),
    ("absorb absorbs absorbed", "release releases released reflect reflects reflected emit emits"),
    ("store stores stored", "release releases released"),
    ("help helps helped protect protects protected", "harm harms harmed hurt hurts damage damages"),
    ("encourage encourages encouraged", "discourage discourages discouraged"),
    ("attract attracts attracted", "repel repels repelled"),
    ("heat heats heated warm warms warmed", "cool cools cooled"),
    ("open opens opened", "close closes closed"),
    ("add adds added", "remove removes removed"),
    ("gain gains gained", "lose loses lost"),
    ("buy buys bought", "sell sells sold"),
    ("lend lends lent", "borrow borrows borrowed"),
    ("faster quicker", "slower"),
    ("stronger", "weaker"),
    ("bigger larger", "smaller"),
    ("cheaper", "dearer costlier expensive"),
    # Indonesian notes: "Klorofil menyerap cahaya" against "memantulkan cahaya".
    (
        "menyerap diserap mengambil diambil menerima diterima menyimpan disimpan",
        "memantulkan dipantulkan melepas dilepas melepaskan dilepaskan mengeluarkan dikeluarkan",
    ),
    ("membuat dibuat", "membuang dibuang"),
    (
        "naik menaikkan meningkat meningkatkan bertambah menambah menambahkan",
        "turun menurunkan menurun berkurang mengurangi",
    ),
    ("masuk memasukkan", "keluar"),
    ("membuka dibuka", "menutup ditutup"),
    ("mendorong didorong", "menarik ditarik"),
    ("memanaskan dipanaskan", "mendinginkan didinginkan"),
    ("membantu melindungi", "merusak merugikan"),
)
OPPOSED = tuple(
    pair
    for mine, theirs in (
        (BLOCKING, ALLOWING),
        (AWAY, BACK),
        (RISE, SINK),
        *((frozenset(a.split()), frozenset(b.split())) for a, b in PAIRS),
    )
    for pair in ((mine, theirs), (theirs, mine))
)
# "Up" and "down" give a direction only after a verb of motion: "the diaphragm moves down",
# not "enzymes speed up the breakdown" or "food breaks down".
MOVES = frozenset(
    "move moves moved moving go goes went going flow flows flowed travel travels travelled "
    "climb climbs climbed drift drifts drifted slide slides slid swim swims swam fly flies flew "
    "pass passes passed come comes came".split()
)
# Words that state the same relation from the other side: "Black moves after White" is
# "White moves before Black".
CONVERSES = (
    ("before", "after"),
    ("above", "below"),
    ("over", "under"),
    ("more", "less"),
    ("earlier", "later"),
    ("first", "last"),
    ("older", "younger"),
    ("higher", "lower"),
    ("closer", "farther"),
    ("closer", "further"),
    ("nearer", "farther"),
    ("bigger", "smaller"),
    ("larger", "smaller"),
    ("heavier", "lighter"),
    ("faster", "slower"),
    ("stronger", "weaker"),
    ("taller", "shorter"),
    ("longer", "shorter"),
    ("hotter", "colder"),
    ("warmer", "cooler"),
    ("denser", "less"),
)
# Every word with an opposite, as stems: they are what changes, not what the sentence is about.
OPPOSITES = frozenset(stem(w) for pair in OPPOSED for side in pair for w in side)
# Words of motion join a sentence as "from" and "to" do: "carry blood away from the heart".
MOTION = AWAY | BACK | frozenset("through across around along onto inside outside".split())
# A note can open with when or where: "When you breathe in, the diaphragm moves down."
LEADING = frozenset("when if in during after before while because as on at once".split())
# Where something goes: "from the lungs into the blood".
TARGETS = frozenset("into to toward towards onto".split())


@dataclass(frozen=True, slots=True)
class _Note:
    """One sentence of a learner's notes, read for the checks below."""

    subject: str | None  # None when no word of it can stand for this sentence alone
    terms: frozenset[str]  # the idea's key terms, which also tie a sentence to it
    verb: str | None  # the first content word after the subject
    own: frozenset[str]
    norms: frozenset[str]
    denied: str | None  # what a negation in the note denies: "not allowed" -> "allowed"
    flow: tuple[str, str] | None  # "from X into Y"
    than: tuple[str, str] | None  # "longer than Y": the comparison and Y


def _directions(words: list[Token]) -> set[str]:
    """The words of a sentence, with "up" and "down" kept only as directions of motion."""
    return {
        t.norm
        for i, t in enumerate(words)
        if t.norm not in {"up", "down"} or (i and words[i - 1].norm in MOVES)
    }


def _main(words: list[Token]) -> list[Token]:
    """The words after a leading clause: "When you breathe in, the diaphragm moves down"."""
    if words and words[0].norm in LEADING and words[-1].clause != words[0].clause:
        return [t for t in words if t.clause != words[0].clause] or words
    return words


def _first(words: list[Token]) -> Token | None:
    found = content_tokens(words)
    return found[0] if found else None


def _source(words: list[Token], i: int) -> int:
    """How many words mark a source at i: "from" is one, "out of" two, anything else none."""
    if words[i].norm == "from":
        return 1
    if words[i].norm == "out" and words[i + 1 : i + 2] and words[i + 1].norm == "of":
        return 2
    return 0


def _flow(words: list[Token]) -> tuple[str, str] | None:
    """(X, Y) of "from X into Y" or "out of X into Y". With two sources, the one right before
    the destination: "heat from the sun evaporates water from the ocean into the air"."""
    for i in range(len(words)):
        size = _source(words, i)
        if not size:
            continue
        rest = words[i + size :]
        source = _first(rest)
        if source is None:
            return None
        after = rest[rest.index(source) + 1 :]
        at = next((k for k, t in enumerate(after) if t.norm in TARGETS), None)
        if at is None:
            return None
        if any(_source(after, k) for k in range(at)):
            continue
        target = _first(after[at + 1 :])
        if target is None or target.stem == source.stem:
            return None
        return source.stem, target.stem
    return None


def _compared(words: list[Token]) -> tuple[str, str, str] | None:
    """(comparison, first thing, second thing) of "summer days are longer than winter days"."""
    norms = [t.norm for t in words]
    if "than" not in norms or norms.index("than") == 0:
        return None
    at = norms.index("than")
    first, second = _first(words[:at]), _first(words[at + 1 :])
    # The comparison is the nearest comparative before "than": "closer to the Sun than".
    word = next(
        (
            n
            for n in reversed(norms[:at])
            if n in {"more", "less", "fewer", "better", "worse"}
            or (len(n) > 4 and n.endswith("er"))
        ),
        None,
    )
    if first is None or second is None or word is None:
        return None
    return word, first.stem, second.stem


def _note(concept: ConceptNode, elsewhere: set[str]) -> _Note | None:
    """The note's subject, the content words after it and how the sentence relates them. Only
    a key term of the idea or a word no other note uses can be the subject ("water" in a water
    cycle cannot), tried on the first two content words: "Root hairs" stands as "hairs"."""
    words = [t for t in _main(tokenize(concept.plain_definition)) if t.norm not in ARTICLES]
    terms = frozenset(t.stem for kt in concept.key_terms for t in tokenize(kt.term))
    if len(words) < 3:
        return None
    subject = next(
        (t for t in content_tokens(words)[:2] if t.stem in terms or t.stem not in elsewhere), None
    )
    after = words[words.index(subject) + 1 :] if subject else words
    # "Not" or "never" deny the verb; "without a stamp" is a condition, not a denial.
    denials = [i for i, t in enumerate(after) if t.norm in DENIALS]
    denied = _first(after[denials[0] + 1 :]) if denials and subject else None
    verb = _first(after)
    compared = _compared(words)
    return _Note(
        subject.stem if subject else None,
        terms,
        verb.stem if verb and subject else None,
        frozenset(t.stem for t in content_tokens(after)),
        frozenset(_directions(words)),
        denied.stem if denied else None,
        _flow(words),
        (compared[0], compared[2])
        if compared and subject and compared[1] == subject.stem
        else None,
    )


def notes_swapped(pack: StudyPack, sentences: Iterable[list[Token]]) -> set[str]:
    """Ideas of a learner's own notes said the other way round, in a sentence about the idea:
    another idea's predicate ("Arteries bring blood back to the heart" when the veins do that),
    the opposite verb or direction ("Valves allow ...", "A resistor increases the current"),
    the two sides of the verb swapped ("Lenders pay interest to borrowers"), the ends of a
    movement swapped ("from the blood into the lungs"), a comparison turned round, or a denial
    dropped ("Phones are allowed" against "not allowed"). A synonym of its own verb ("The veins
    carry blood back") keeps a word only its own note has, so it stays right; so does a passive
    sentence, which names the doer after "by"."""
    stems_of = {c.id: {t.stem for t in tokenize(c.plain_definition)} for c in pack.concepts}
    notes: dict[str, _Note] = {}
    for c in pack.concepts:
        elsewhere = set().union(*(v for k, v in stems_of.items() if k != c.id))
        if found := _note(c, elsewhere):
            notes[c.id] = found
    swapped: set[str] = set()
    for words in sentences:
        if any(t.norm in NEGATIONS for t in words):
            continue
        stems = [t.stem for t in words]
        content = [t.stem for t in content_tokens(words)]
        passive = any(t.norm == "by" for t in words)
        flow, compared = _flow(words), _compared(words)
        for cid, note in notes.items():
            # The swapped ends of a movement, in a sentence about this idea: its subject, or a
            # key term other than the two ends when the note has no subject of its own ("In
            # osmosis, water moves from a dilute solution into a concentrated one").
            if note.flow is not None and flow == note.flow[::-1]:
                anchor = {note.subject} if note.subject else note.terms - set(note.flow)
                if anchor & set(stems):
                    swapped.add(cid)
                    continue
            if note.subject is None or note.subject not in stems:
                continue
            after = words[stems.index(note.subject) + 1 :]
            if note.denied is not None:
                if note.denied in {t.stem for t in after}:
                    swapped.add(cid)
                continue
            said = {t.stem for t in content_tokens(after)}
            said_norms = _directions(after)
            # The sentence is about this subject when it opens its main clause: "The burner
            # warms up the air" is not about a note whose subject is "warm".
            leads = (_first(_main(words)) or words[0]).stem == note.subject
            whole = {t.norm for t in words}
            converse = any(
                (a in note.norms and b in whole) or (b in note.norms and a in whole)
                for a, b in CONVERSES
            )
            # Another note that mentions this subject too may be the one the sentence restates,
            # with its verb: "Fotosintesis membutuhkan cahaya matahari" takes nothing from
            # "Klorofil menyerap cahaya matahari".
            borrowed = (
                leads
                and not passive
                and any(
                    len(said & (other.own - note.own)) >= 2
                    and not said & (note.own - other.own)
                    and other.verb in said
                    for oid, other in notes.items()
                    if oid != cid
                    and other.denied is None
                    and note.subject not in stems_of[oid]
                    # "Rainwater runs off into rivers" is about water too.
                    and not (len(note.subject) >= 4 and note.subject in (other.subject or ""))
                )
            )
            # An opposite verb says the reverse only about the same thing: "The membrane lets
            # nutrients in" is not the reverse of "keeps harmful substances out".
            rest = note.own - {note.verb} - OPPOSITES
            same_thing = len(said & rest) >= min(2, len(rest))
            opposed = (
                leads
                and same_thing
                and any(
                    note.norms & mine and said_norms & theirs and not said_norms & mine
                    for mine, theirs in OPPOSED
                )
            )
            # The other side of the verb comes first, then the verb: "Lenders pay interest to
            # borrowers" against "Borrowers pay interest to lenders".
            # A comparison has its own check: "Guidebooks cost more than tickets" is right.
            sides = (
                not passive
                and not converse
                and compared is None
                and len(content) >= 3
                and content[0] in note.own - {note.subject, note.verb}
                and content[1] == note.verb
                and note.subject in content[2:]
            )
            turned = note.than is not None and compared == (
                note.than[0],
                note.than[1],
                note.subject,
            )
            if borrowed or opposed or sides or turned:
                swapped.add(cid)
    return swapped


def misstated(
    pack: StudyPack, text: str, tokens: list[Token], graded: Iterable[ConceptGrade]
) -> set[str]:
    """Ideas the recall contradicts with one of the lesson's listed misconceptions.

    A negation in or just before the misconception leaves it alone: "the president does not
    make laws" is right. So does less of the subject of a misconception that says how something
    changes: "less resistance makes the current faster" states the reverse. Only the word right
    before the subject is read for that.
    """
    graded = list(graded)
    # A misconception the learner calls false is not claimed: "Some say …, but that is wrong."
    parts = statements(tokens)
    claims = _called_false(tokens, parts)
    called = {t.start for t, part in zip(tokens, parts, strict=True) if part in claims}
    tokens = steered(tokens, graded)
    sentences: dict[int, list[Token]] = {}
    for i, token in enumerate(tokens):
        if not (token.stem in MAKE and i + 1 < len(tokens) and tokens[i + 1].norm in SURE):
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
    swapped = set() if pack.is_synthetic else notes_swapped(pack, sentences.values())
    for concept in pack.concepts:
        if not pack.is_synthetic and (
            concept.id in swapped or _notes_reversed(concept.plain_definition, sentences.values())
        ):
            found.add(concept.id)
        for phrase in concept.misconceptions:
            want = [t.stem for t in tokenize(phrase)]
            changes = any(word in UP or word in DOWN for word in want)
            # A new condition starts a new statement: "arus lebih lambat, kalau hambatan naik"
            # does not say current slows resistance. "When resistance doubles, current doubles"
            # is still one claim.
            if want and any(
                not any(
                    words[k].clause != words[k - 1].clause and words[k].norm in CONDITIONS
                    for k in range(first + 1, last + 1)
                )
                and not any(t.norm in CONTRAST for t in words[first : last + 1])
                and not _negated(words, first, last)
                and not any(t.start in called for t in words[first : last + 1])
                and not (changes and _less(words, have, first))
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


# Words that hold something steady: "while the voltage stays the same", "at constant voltage".
HELD = frozenset("same constant fixed steady unchanged tetap sama".split())


def _held(words: list[Token], at: int) -> bool:
    """A term held steady right where it is named: "the voltage stays the same"."""
    return at >= 0 and any(t.norm in HELD for t in words[max(0, at - 2) : at + 4])


# A verb that repeats the move just named: "as resistance grows, so does current".
ECHO = frozenset("does do did will".split())


def _echoed(tokens: list[Token]) -> list[Token]:
    """Each verb that repeats the last direction word of its sentence, read as that word and
    placed after the thing it is about: "as resistance grows, so does the current" reads "… the
    current grows", and "current does too" reads "current grows too"."""
    read = list(tokens)
    for i, token in enumerate(tokens):
        if token.norm not in ECHO:
            continue
        way = next(
            (
                t.stem
                for t in reversed(tokens[:i])
                if t.sentence == token.sentence and (t.stem in UP or t.stem in DOWN)
            ),
            None,
        )
        if way is None:
            continue
        after = tokens[i + 1] if i + 1 < len(tokens) else None
        if i and tokens[i - 1].norm == "so":
            subject = next((t for t in tokens[i + 1 :] if t.norm not in ARTICLES), None)
            if subject is not None and subject.sentence == token.sentence:
                read[i] = replace(token, stem=way, start=subject.end, end=subject.end)
        elif after and after.sentence == token.sentence and after.norm in {"too", "also"}:
            read[i] = replace(token, stem=way)
    return sorted(read, key=lambda t: t.start)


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
    tokens = _echoed(steered(tokens, graded))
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
                        h.key_term not in own
                        and h.start < marks[-1]
                        and not _held(words, index.get(h.start, -1))
                        for h in mentioned[sentence]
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


def in_one_sentence(grading: Grading, tokens: list[Token]) -> Grading:
    """Credit only the key terms of an idea that meet in one sentence, the one holding the most.

    Terms pooled from different sentences do not state the idea: "The mitochondria store the
    energy as glucose. ATP is a waste gas." names energy and ATP but never says ATP stores it.
    A sentence that points back or adds to the one before goes on with it: "The mitochondria
    make energy. It is stored as ATP." "The cell takes in glucose. Oxygen is also taken in."
    """
    sentences: dict[int, list[str]] = {}
    for token in tokens:
        sentences.setdefault(token.sentence, []).append(token.norm)

    def goes_on(words: list[str]) -> bool:
        # Pointing back happens before the first content word: "Then it is stored".
        first = next((i for i, word in enumerate(words) if word not in STOPWORDS), len(words))
        return (
            bool(REFERS.intersection(words[: first + 1]) or ALSO.intersection(words))
            or words[-1] == "too"
        )

    linked = sorted(s for s, words in sentences.items() if goes_on(words))
    concepts = []
    for g in grading.concepts:
        terms: dict[int, set[str]] = {}
        for hit in g.hits:
            terms.setdefault(hit.sentence, set()).add(hit.key_term)
        windows = [{s} for s in terms] + [{s - 1, s} for s in linked]
        held = [set().union(*(terms.get(s, ()) for s in window)) for window in windows]
        most = max(range(len(windows)), key=lambda i: len(held[i]), default=None)
        best, stated = (windows[most], held[most]) if most is not None else (set(), set())
        if len(stated) == len(g.covered):
            concepts.append(g)
            continue
        concepts.append(
            replace(
                g,
                hits=tuple(h for h in g.hits if h.sentence in best),
                covered=tuple(t for t in g.covered if t in stated),
                missing=tuple(kt.term for kt in g.concept.key_terms if kt.term not in stated),
            )
        )
    score = weighted_percent(
        (g.concept.weight, len(g.covered), len(g.concept.key_terms)) for g in concepts
    )
    return Grading(tuple(concepts), grading.links, score)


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


def lesson_wording(
    pack: StudyPack, tokens: list[Token], min_tokens: int = 12
) -> Literal["copied", "close"] | None:
    """ "copied" for a paste: nearly every run of words is the lesson's, or the lesson's runs come
    back once padding is dropped. "close" for recall that keeps much of the lesson's wording.

    A sentence that is one of the key-idea labels does not count: the app shows the labels to
    be remembered, so saying them back is the goal, even where the lesson uses the same words.
    """
    labels = {tuple(t.norm for t in tokenize(c.label)) for c in pack.concepts}
    sentences: dict[int, list[str]] = {}
    for token in tokens:
        sentences.setdefault(token.sentence, []).append(token.norm)
    tokens = [t for t in tokens if tuple(sentences[t.sentence]) not in labels]
    if len(tokens) < min_tokens:
        return None
    pieces = [[t.norm for t in tokenize(piece)] for piece in lesson_pieces(pack)]
    known = {run for norms in pieces for run in _runs(norms)}
    mine = _shingles(tokens)
    ratio = sum(s in known for s in mine) / len(mine) if mine else None
    if ratio is not None and ratio >= PASTE_RATIO:
        return "copied"
    # Pasted text padded with junk or filler words, or cut into short pieces, still repeats the
    # lesson's runs once the words the lesson never uses are left out.
    lesson = {norm for norms in pieces for norm in norms}
    kept = [t.norm for t in tokens if t.norm in lesson]
    padded = sum(run in known for run in _runs(kept)) >= COPY_RUNS
    source = set(_runs([t.norm for t in tokenize(pack.source_text)]))
    covered = len(source.intersection(_runs(kept))) / len(source) if source else 0
    if padded and covered >= COVER_RATIO:
        return "copied"
    if (padded and ratio is not None and ratio >= 0.5) or (
        ratio is not None and ratio >= COPY_RATIO
    ):
        return "close"
    return None


# Short lists spread across sentences can have an introduction and a time or place.
TOPIC_INTRO = re.compile(
    r"(?:(?:^| )(?:talked about|talks about|talk about|talking about|learned about|learnt about|"
    r"read about|is about|was about|are about|were about|discussed|mention|mentioned|mentions|"
    r"covered|covers|cover|studied|reviewed|includes|included|include|named|names|liked|likes|"
    r"like|went over|goes over|go over|membahas|belajar tentang|mempelajari|menyebutkan)"
    r"|['\u2019]s about)(?: the)?$"
)
# After a topic introduction, "in" or "of" between two terms still only names them: "It covers
# glycolysis in the cytoplasm".
TOPIC_GAPS = frozenset("in of with inside within".split())
# Filler between key terms says nothing: "maybe mitochondria do something with energy and ATP".
# It joins terms like a comma, but only in a sentence that hedges or stays vague on purpose.
VAGUE_MARKS = frozenset(
    "maybe perhaps probably possibly somehow somewhere something stuff whatever etc things thing "
    "mungkin sesuatu entah".split()
)
# Words that say nothing at all: with them a place says nothing either, "does something in the
# cytoplasm".
EMPTY_MARKS = frozenset("somehow somewhere something stuff whatever things thing sesuatu".split())
PLACES = frozenset("in on at into inside from to of di ke dari".split())
VAGUE = VAGUE_MARKS | frozenset(
    "go goes went do does did show shows showed up come comes came happen happens happened "
    "with the a an and also some pergi muncul melakukan dengan dan ada".split()
)


def _vague(gap: str, places: bool = False) -> bool:
    words = re.findall(r"[a-z]+", gap)
    return bool(words) and all(word in VAGUE or (places and word in PLACES) for word in words)


def _names_only(text: str, spans: list[tuple[int, int]]) -> bool:
    """An introduction can hide a long list. Short lists need an empty predicate in every
    sentence that names terms, so one vague sentence does not erase a real explanation."""
    # Overlapping hits from different ideas count once. Keep multiword terms together.
    terms: list[tuple[int, int]] = []
    for start, end in sorted(spans):
        if terms and start < terms[-1][1]:
            terms[-1] = (terms[-1][0], max(end, terms[-1][1]))
        else:
            terms.append((start, end))
    # A list can run across semicolons: "three branches; legislative; executive".
    sentences: list[tuple[int, int]] = []
    for left, right in sentence_spans(text):
        if sentences and text[sentences[-1][1] - 1] == ";":
            sentences[-1] = (sentences[-1][0], right)
        else:
            sentences.append((left, right))
    only_empty = True
    for left, right in sentences:
        named = [(a, b) for a, b in terms if left <= a < right]
        if not named:
            continue
        gaps = [text[b:c].strip().lower() for (_, b), (c, _) in zip(named, named[1:], strict=False)]
        # A colon, semicolon or dash between terms joins them like a comma: "three branches:
        # legislative, executive, judicial".
        gaps = [re.sub(r",+", ",", re.sub(r"\s*[:;\u2013\u2014-]\s*", ",", gap)) for gap in gaps]
        prefix = " ".join(text[left : named[0][0]].lower().split())
        # "This lesson is all about …" introduces as "is about" does.
        topic = TOPIC_INTRO.search(" ".join(w for w in prefix.split() if w not in PADDING))
        if topic:
            gaps = [re.sub(r"\bthe\b", "", gap).strip() for gap in gaps if gap]
        joins = {",", "+", "and", ", and", ",and", "dan", ", dan"} | (
            TOPIC_GAPS if topic else set()
        )
        said = re.findall(r"[a-z]+", text[left:right].lower())
        hedged = any(word in VAGUE_MARKS for word in said)
        empty = any(word in EMPTY_MARKS for word in said)
        if any(gap not in joins and not (hedged and _vague(gap, empty)) for gap in gaps):
            only_empty = False
            continue
        tail = " ".join(
            w
            for w in text[named[-1][1] : right].rstrip(".!?;\n").lower().split()
            if w not in PADDING
        )
        # The rest of a possessive term is still the term: "… and Ohm's law".
        tail = re.sub(r"^['\u2019]s [a-z]+ ?", "", tail)
        # In a hedged sentence, filler before or after the terms says nothing either:
        # "maybe current and voltage come up somehow".
        vague_tail = hedged and (not tail or _vague(tail, empty))
        if len(named) >= 5 and (not tail or tail in EMPTY_PREDICATES or vague_tail):
            return True
        if topic and re.fullmatch(
            r"(?:(?:and|dan) [a-z]+|today|yesterday|in class|last week|in the lesson|hari ini|kemarin|di kelas)?",
            tail,
        ):
            continue
        # "The cytoplasm is important." names a term as "Glucose is important." does.
        bare = " ".join(w for w in prefix.split() if w not in {"a", "an", "the"})
        if (bare and not (hedged and _vague(prefix, empty))) or (
            tail not in EMPTY_PREDICATES and not vague_tail
        ):
            only_empty = False
    return only_empty


# A learner who says they list words lists them: "The words I remember are ...", "Key words:".
LIST_INTRO = re.compile(
    r"(?:^| )(?:(?:the|my|some) )?(?:(?:key|main|important) )?(?:words?|terms?|keywords?)"
    r"(?: that)?(?: (?:i|we))?(?: can)?(?: (?:remember|recall|know|learned|learnt))?"
    r"(?: are| is|:)$"
    r"|(?:^| )kata(?:-kata| kata)?(?: kunci(?:nya)?)?(?: yang (?:saya|aku) ingat)?(?: adalah|:)$"
)
# Words that only lead a sentence on from the one before: "Then slows resistance."
LEADS_ON = frozenset("then and next also lalu kemudian terus dan juga".split())
# A run of terms this long with no small word or mark between them is a list.
RUN_ON_WORDS = 10


def _sentence_words(text: str, tokens: list[Token]) -> list[tuple[tuple[int, int], list[Token]]]:
    spans = sentence_spans(text)
    found: dict[int, list[Token]] = {}
    for token in tokens:
        found.setdefault(token.sentence, []).append(token)
    return [(spans[s], words) for s, words in sorted(found.items())]


def _grammar(words: list[Token]) -> bool:
    """A small word that builds a sentence: not an article, a word that joins a list, or a word
    that leads on from the sentence before."""
    start = 1 if words and words[0].norm in LEADS_ON else 0
    return any(
        t.stop and t.norm not in ARTICLES and t.norm not in LIST_JOINS for t in words[start:]
    )


def _run_on(text: str, tokens: list[Token], spans: list[tuple[int, int]]) -> bool:
    """One long sentence of key terms with no small word or mark between them: "flow charge push
    current slows resistance voltage equals current times resistance more resistance less
    current"."""
    for (left, right), words in _sentence_words(text, tokens):
        if len(words) < RUN_ON_WORDS or RELATION_MARKS.search(text[left:right]) or _grammar(words):
            continue
        # Commas that part statements ("DPR membuat undang-undang, presiden menjalankan ...")
        # are not a list's; commas that part single words are: "flow, charge, push, ...".
        clauses: dict[int, int] = {}
        for t in words:
            clauses[t.clause] = clauses.get(t.clause, 0) + 1
        if 2 * sum(size == 1 for size in clauses.values()) < len(clauses) - 1:
            continue
        named = sum(any(a <= t.start < b for a, b in spans) for t in words)
        if 5 * named >= 3 * len(words):
            return True
    return False


def _declared_list(text: str, tokens: list[Token], spans: list[tuple[int, int]]) -> bool:
    """The answer says it lists words, and no other sentence adds a small word that builds a
    sentence: "The words I remember are flow charge push current. Then slows resistance."."""
    declared = False
    for (left, right), words in _sentence_words(text, tokens):
        named = sorted({a for a, _ in spans if left <= a < right})
        if not named:
            continue
        prefix = " ".join(text[left : named[0]].lower().split())
        listed = [t for t in words if t.start >= named[0]]
        if len(named) >= 2 and LIST_INTRO.search(prefix) and not _grammar(listed):
            declared = True
        elif _grammar(words):
            return False
    return declared


# Joining words a dyslexic speller still writes: "wen the curent goes doun becuz ..." explains.
GLUE = (STOPWORDS - ARTICLES) | CAUSAL_WORDS | UP | DOWN | MOTION | RELATION_WORDS
SINGLE_GLUE = frozenset(_single(word) for word in GLUE)
# Common joining words read through a typo; a short fixed list, so "sure" is never "sube".
TYPO_GLUE = (
    "because when then that this with from into what which where while there their they them "
    "than also does have been were will would could should about after before over under through "
    "down karena kalau jika yang dengan untuk dari akan juga lebih menjadi adalah ketika"
).split()


def _misspelt_glue(norm: str) -> bool:
    """A joining word with a slip of spelling: "upp", "wen", "doun", "becuz"."""
    if len(norm) < 3 or not norm.isalpha() or norm in GLUE or norm in ARTICLES:
        return False
    return _single(norm) in SINGLE_GLUE or any(
        classify(norm, word) in ("edit_distance", "phonetic_match") for word in TYPO_GLUE
    )


def _keyword_list(
    text: str, tokens: list[Token], words: list[Token], spans: list[tuple[int, int]]
) -> bool:
    if not tokens:
        return False
    if _run_on(text, tokens, spans) or _declared_list(text, tokens, spans):
        return True
    # Share of joining words and relation marks in everything written: one "Notes:" in front
    # of a list of terms does not turn the list into an explanation.
    # Direction words state a relationship too: "resistance goes up, current goes down".
    marks = RELATION_MARKS.findall(text)
    # So do cause-and-effect verbs, in any language: "makes the laws", "DPR membuat".
    glue = [
        t
        for t in tokens
        if (t.stop and t.norm not in ARTICLES)
        or t.stem in UP
        or t.stem in DOWN
        or t.norm in MOTION
        or t.norm in CAUSAL_WORDS
        or translate(t.norm) in CAUSAL_WORDS
        or t.norm in RELATION_WORDS
        or (not any(a <= t.start < b for a, b in spans) and _misspelt_glue(t.norm))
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
    return listing or repeating or joined or _names_only(text, spans)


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
    # A copy earns nothing: the report blanks every idea it names. Recall that keeps much of the
    # lesson's wording is capped like a list.
    wording = lesson_wording(pack, tokens)
    if wording == "copied":
        flags.append("copied_from_lesson")
    elif wording == "close":
        flags.append("close_to_lesson_wording")
        cap = min(cap, KEYWORD_LIST_CAP)
    # Text with no key term in it is not a list of key words; it already scores 0.
    if spans and _keyword_list(text, tokens, words, spans):
        flags.append("keyword_list_without_explanation")
        cap = min(cap, KEYWORD_LIST_CAP)
    return flags, cap
