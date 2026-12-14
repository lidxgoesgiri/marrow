"""Decide whether a learner's word is a forgivable form of an answer-key term."""

from functools import lru_cache
from typing import Literal

from app.normalize.editdist import osa_distance
from app.normalize.phonetic import skeleton

Reason = Literal[
    "exact", "ocr_noise_fix", "bilingual_codeswitch", "phonetic_match", "edit_distance"
]

# Handwriting OCR confusions: 0/o, 1 and | for l (or i), 5/s, "rn" for "m", "vv" for "w".
_OCR_AS_L = str.maketrans("015|", "olsl")
_OCR_AS_I = str.maketrans("015|", "oisi")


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
    size = len(target)
    # Terms of three letters or less (atp, co2, dna) only match exactly or by alias.
    if size <= 3 or len(learner) < 3 or abs(len(learner) - size) > 3:
        return None
    distance = osa_distance(learner, target, 3)
    if size >= 6 and distance <= 3 and skeleton(learner) == skeleton(target):
        return "phonetic_match"
    # A typo keeps the first letter, or swaps the first two. This keeps "well" from becoming
    # "cell" and "increase" from becoming "decrease".
    same_start = learner[0] == target[0] or learner[:2] == target[1::-1]
    limit = 1 if size <= 5 else 2 if size <= 9 else 3
    return "edit_distance" if distance <= limit and same_start else None
