"""Decide whether a learner's word is a forgivable form of an answer-key term."""

from collections.abc import Callable
from functools import lru_cache
from typing import Literal

from app.normalize.editdist import osa_distance
from app.normalize.phonetic import skeleton
from app.normalize.tokenizer import Token, stem

Reason = Literal[
    "exact", "ocr_noise_fix", "bilingual_codeswitch", "phonetic_match", "edit_distance"
]

# Handwriting OCR confusions: 0/o, 1 and | for l (or i), 5/s, "rn" for "m", "vv" for "w".
_OCR_AS_L = str.maketrans("015|", "olsl")
_OCR_AS_I = str.maketrans("015|", "oisi")
# From this length a sound-alike spelling with the right first letter counts however many
# letters differ: "chlorofil" is chlorophyll. Shorter words share sound patterns too often.
LONG_WORD = 8
# A word written for another with the same sound: "it brakes into two".
SOUND_ALIKES = {"brake": "break", "braking": "breaking"}
# Verbs after which "to" can be "too" by sound: "no branch gets to powerful".
LINKING = frozenset(
    "is are was were be been being get gets got gotten getting become becomes becoming became "
    "grow grows growing grew".split()
)
# What a count of two is made of: "it brakes into too peices" is two pieces.
PIECES = ("piece", "molecule", "part", "half", "halve")


def _ocr_readings(word: str) -> list[str]:
    readings = []
    for table in (_OCR_AS_L, _OCR_AS_I):
        reading = word.translate(table).replace("rn", "m").replace("vv", "w")
        if reading != word:
            readings.append(reading)
    return readings


@lru_cache(maxsize=65_536)
def classify(learner: str, target: str, translated: str | None = None) -> Reason | None:
    """Both strings are comparable keys (see tokenizer.term_key).

    `translated` is the English key of the learner's word when it is an
    Indonesian or Spanish word from the bilingual lexicon.
    """
    if learner == target:
        return "exact"
    if target in _ocr_readings(learner):
        return "ocr_noise_fix"
    if translated is not None and translated == target:
        return "bilingual_codeswitch"
    # A plural spelled by sound: "lawz" or "lawes" for laws, "leafs" for leaves.
    if (
        (learner.endswith("z") and stem(learner[:-1] + "s") == target)
        or (learner.endswith("es") and stem(learner[:-2] + "s") == target)
        or (learner.endswith("f") and target.endswith("ve") and learner[:-1] == target[:-2])
        or SOUND_ALIKES.get(learner) == target
    ):
        return "phonetic_match"
    size = len(target)
    # Terms of three letters or less (atp, co2, dna) only match exactly or by alias.
    if size <= 3 or len(learner) < 3 or abs(len(learner) - size) > 3:
        return None
    # "f" for "ph" is one sound, not two typos: "fizics", "chlorofil".
    said, meant = learner.replace("ph", "f"), target.replace("ph", "f")
    distance = osa_distance(said, meant, 3)
    if (
        size >= 6
        and skeleton(learner) == skeleton(target)
        and (distance <= 3 or (size >= LONG_WORD and said[0] == meant[0]))
    ):
        return "phonetic_match"
    # A short word two letters shorter than the term is another word: "makes" is not "market".
    if len(said) <= 4 and len(meant) - len(said) >= 2:
        return None
    # A typo keeps the first letter, or swaps the first two. This keeps "well" from becoming
    # "cell" and "increase" from becoming "decrease".
    same_start = said[0] == meant[0] or said[:2] == meant[1::-1]
    limit = 1 if size <= 5 else 2 if size <= 9 else 3
    return "edit_distance" if distance <= limit and same_start else None


def sounds_like(tokens: list[Token], i: int, too: Callable[[Token], bool]) -> str | None:
    """Read a sound-alike from its neighbours in the same clause.

    "two" right after "into" or before what is counted: "split into to pyruvate", "too peices".
    "too" after a linking verb, or one spelled by sound, and before a word `too` accepts: "no
    branch gets to powerful", "geting to powerful". None: the word as written.
    """
    token = tokens[i]
    if token.norm not in ("to", "too", "two", "won"):
        return None
    before, after = (
        tokens[j] if 0 <= j < len(tokens) and tokens[j].clause == token.clause else None
        for j in (i - 1, i + 1)
    )
    if token.norm == "won":
        return "one" if not token.stop and after and after.norm == "branch" else None
    if (before and before.norm == "into") or (
        after
        and (
            any(classify(after.stem, piece) for piece in PIECES)
            or (token.norm == "too" and not after.stop and after.stem != after.norm)
        )
    ):
        return None if token.norm == "two" else "two"
    # Only a sound-alike: "going" is one letter from "growing" but is another word.
    linked = before is not None and any(
        classify(before.norm, verb) in ("exact", "phonetic_match") for verb in LINKING
    )
    return "too" if token.norm in ("to", "two") and linked and after and too(after) else None
