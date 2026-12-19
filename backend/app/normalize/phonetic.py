"""Sound-alike skeleton for dyslexia-friendly matching.

'mitokndria' and 'mitochondria' both become 'mtkndr': spell by sound, keep the
consonants, drop the vowels after the first letter.
"""

import re

_RULES = [
    (re.compile(r"[^a-z]"), ""),
    (re.compile(r"ph"), "f"),
    (re.compile(r"gh"), ""),
    (re.compile(r"ck"), "k"),
    (re.compile(r"ch"), "k"),
    (re.compile(r"[ts]io"), "s"),
    (re.compile(r"dg"), "j"),
    (re.compile(r"q"), "k"),
    (re.compile(r"x"), "ks"),
    (re.compile(r"z"), "s"),
    (re.compile(r"v"), "f"),
    (re.compile(r"c(?=[eiy])"), "s"),
    (re.compile(r"c"), "k"),
    (re.compile(r"g(?=[eiy])"), "j"),
    (re.compile(r"^kn"), "n"),
    (re.compile(r"^wr"), "r"),
    (re.compile(r"^ps"), "s"),
    (re.compile(r"(?<=.)h"), ""),
    # A "w" that ends a vowel is not sounded: "glukows" sounds like glucose.
    (re.compile(r"(?<=[aeiouy])w(?![aeiouy])"), ""),
    (re.compile(r"(.)\1+"), r"\1"),
]
_LATER_VOWELS = re.compile(r"[aeiouy]")
_REPEATS = re.compile(r"(.)\1+")


def skeleton(word: str) -> str:
    sound = word
    for pattern, replacement in _RULES:
        sound = pattern.sub(replacement, sound)
    if not sound:
        return ""
    return _REPEATS.sub(r"\1", sound[0] + _LATER_VOWELS.sub("", sound[1:]))
