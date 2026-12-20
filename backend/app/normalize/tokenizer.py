"""Split learner text into tokens while keeping offsets into the original string.

Every rule here is mirrored in the offline TypeScript engine, so keep it plain:
no locale-dependent casing, no external tokenizer.
"""

import re
import unicodedata
from bisect import bisect_right
from dataclasses import dataclass

# A word is letters/digits plus combining accents typed in decomposed form. "|" stays
# inside words because handwriting OCR reads "l" as "|"; only the forgiving grader
# repairs it, the strict grader sees exactly what was written.
_WORD = re.compile(r"(?:[^\W_][\u0300-\u036f]*|\|)+")
_CONTRACTION = re.compile(r"['’]t\b", re.IGNORECASE)
_SENTENCE = re.compile(r"[^.!?;\n]+[.!?;\n]*")
# A clause ends at a sentence end, a comma or a colon: "with no change, so ..." starts a new one.
_CLAUSE = re.compile(r"[^.!?;:,\n]+[.!?;:,\n]*")

INDONESIAN = frozenset(
    """
    ada adalah agar aku akan atau bahwa begitu bisa bukan dalam dan deh dengan dgn di dia gak
    gitu ia ini itu jadi jika juga kalau kami karena kemudian ke kita kok lagi lalu maka mereka
    nggak nya oleh pada para saja sama saya seperti sebagai sehingga si sih sudah supaya tapi
    terus tetapi tidak untuk utk ya yang yg
    """.split()
)
STOPWORDS = INDONESIAN | frozenset(
    # English function words, plus a few common words that look like key terms
    # one letter away ("call"/"cell", "well"/"cell") and must never be rescued.
    """
    a about above after again against all also am an and any are as at be because been before
    being below between both but by call called can could did do does doing during etc for from
    further get gets got had has have having he her here hers herself him himself his how if in
    into is it its itself just kind let like lot lots me might mine must my myself no nor not of
    off on once only or our ours ourselves out over own really s same she should so some sort
    such t tell than that the their theirs them themselves then there these they thing things
    this those through to under until very was way we well were what when where which while who
    whom why will with would you your yours yourself yourselves
    """
    # Spanish
    """
    al como con cuando de del e el en entonces era es esa ese eso esta este esto estas estos hay
    la las le les lo los mas muy o para pero por porque que se si sin son su sus tambien u un una
    unas unos y ya
    contra cual cuales desde donde durante entre eran estar fue fueron hasta mientras ningun
    ninguna ninguno puede pueden quien quienes ser sobre tiene tienen
    """.split()
)


@dataclass(frozen=True, slots=True)
class Token:
    surface: str  # exactly as the learner wrote it
    norm: str  # lowercase, accents removed
    stem: str  # norm without a plural ending
    start: int
    end: int
    sentence: int
    stop: bool  # function word: never matched against key terms
    clause: int  # numbered across the whole text, like sentence


def fold(text: str) -> str:
    """Lowercase and strip accents: 'Oxígeno' -> 'oxigeno', 'CO₂' -> 'co2'."""
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(c for c in decomposed if not unicodedata.category(c).startswith("M")).lower()


def stem(word: str) -> str:
    """Drop English plural endings so 'branches' and 'branch' compare equal."""
    if len(word) >= 5 and word.endswith("es") and word[:-2].endswith(("ch", "sh", "x", "z", "ss")):
        return word[:-2]
    if len(word) >= 4 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def sentence_spans(text: str) -> list[tuple[int, int]]:
    return [m.span() for m in _SENTENCE.finditer(text)]


def tokenize(text: str) -> list[Token]:
    starts = [s for s, _ in sentence_spans(text)]
    clauses = [m.start() for m in _CLAUSE.finditer(text)]
    tokens = []
    for match in _WORD.finditer(text):
        norm = fold(match.group())
        if not norm:
            continue
        tokens.append(
            Token(
                surface=text[match.start() : match.end()],
                norm=norm,
                stem=stem(norm),
                start=match.start(),
                end=match.end(),
                sentence=max(bisect_right(starts, match.start()) - 1, 0),
                stop=norm in STOPWORDS or bool(_CONTRACTION.match(text, match.end())),
                clause=max(bisect_right(clauses, match.start()) - 1, 0),
            )
        )
    return tokens


def content_tokens(tokens: list[Token]) -> list[Token]:
    return [t for t in tokens if not t.stop]


def term_key(phrase: str) -> str:
    """Comparable form of an answer-key term: content-word stems joined without spaces."""
    return "".join(t.stem for t in content_tokens(tokenize(phrase)))
