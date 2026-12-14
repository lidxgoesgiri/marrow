"""Turn pasted notes into a StudyPack answer key, deterministically and offline.

One concept per chosen sentence; its key terms are the sentence's most
distinctive words (frequent in the notes, but not in every sentence).
"""

import hashlib
import math
import re

from app.normalize.tokenizer import Token, content_tokens, sentence_spans, term_key, tokenize
from app.platform.apperr import AppError
from app.study.model import CausalLink, ConceptNode, KeyTerm, MicroCheck, StudyPack

MAX_NOTES = 8000
MAX_CONCEPTS = 5
MIN_CONCEPTS = 2
TERMS_PER_CONCEPT = 2
# Everyday words that make weak key terms even though they are not function words.
WEAK_WORDS = frozenset(
    [
        "about",
        "across",
        "also",
        "always",
        "another",
        "around",
        "away",
        "back",
        "became",
        "become",
        "becomes",
        "before",
        "being",
        "best",
        "better",
        "big",
        "came",
        "come",
        "comes",
        "could",
        "day",
        "days",
        "different",
        "does",
        "done",
        "each",
        "even",
        "every",
        "example",
        "first",
        "found",
        "give",
        "given",
        "gives",
        "going",
        "good",
        "great",
        "help",
        "helps",
        "here",
        "high",
        "important",
        "into",
        "keep",
        "keeps",
        "kind",
        "know",
        "known",
        "large",
        "later",
        "less",
        "like",
        "little",
        "long",
        "look",
        "made",
        "main",
        "make",
        "makes",
        "many",
        "means",
        "more",
        "most",
        "much",
        "must",
        "need",
        "needs",
        "new",
        "next",
        "not",
        "now",
        "number",
        "often",
        "old",
        "one",
        "only",
        "other",
        "others",
        "over",
        "part",
        "parts",
        "people",
        "place",
        "put",
        "said",
        "see",
        "seen",
        "several",
        "should",
        "show",
        "shows",
        "side",
        "small",
        "some",
        "something",
        "sometimes",
        "start",
        "still",
        "such",
        "take",
        "takes",
        "than",
        "then",
        "there",
        "these",
        "thing",
        "things",
        "think",
        "those",
        "three",
        "through",
        "time",
        "times",
        "today",
        "together",
        "turn",
        "turns",
        "two",
        "under",
        "until",
        "up",
        "use",
        "used",
        "uses",
        "using",
        "very",
        "want",
        "way",
        "ways",
        "well",
        "what",
        "when",
        "where",
        "which",
        "while",
        "who",
        "why",
        "will",
        "within",
        "without",
        "work",
        "works",
        "would",
        "year",
        "years",
    ]
)
NOUN_CUES = frozenset(
    [
        "a",
        "an",
        "the",
        "this",
        "that",
        "these",
        "those",
        "of",
        "in",
        "into",
        "on",
        "onto",
        "at",
        "by",
        "for",
        "from",
        "with",
        "without",
        "to",
        "and",
        "or",
        "as",
        "own",
        "their",
        "its",
        "our",
        "your",
        "my",
        "his",
        "her",
        "some",
        "many",
        "much",
        "more",
        "most",
        "few",
        "several",
        "each",
        "every",
        "all",
        "any",
        "both",
        "no",
        "than",
        "about",
        "between",
        "through",
        "under",
        "over",
        "within",
    ]
)
CAUSAL = re.compile(
    r"\b(because|so|therefore|causes?|leads? to|produces?|makes?|results? in|turns? into|allows?|"
    r"stops?|prevents?)\b"
)


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def _short(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0]
    return f"{cut}…"


def _candidates(sentence: str) -> list[tuple[str, str]]:
    """(key, display) for noun-like words and for word pairs written side by side ("carbon dioxide").

    shortcut: "noun-like" means first word, or right after an article, preposition, or comma.
    No part-of-speech model; good enough to keep verbs such as "captures" out of answer keys.
    """
    tokens = tokenize(sentence)

    def fits(token: Token) -> bool:
        return (
            not token.stop
            and len(token.norm) >= 4
            and not token.norm.isdigit()
            and token.stem not in WEAK_WORDS
        )

    def noun_like(i: int) -> bool:
        if i == 0:
            return True
        gap = sentence[tokens[i - 1].end : tokens[i].start]
        return tokens[i - 1].norm in NOUN_CUES or any(mark in gap for mark in ",:;(")

    found = []
    for i, token in enumerate(tokens):
        if not (fits(token) and noun_like(i)):
            continue
        found.append((token.stem, token.norm))
        after = tokens[i + 1] if i + 1 < len(tokens) else None
        if after and fits(after) and sentence[token.end : after.start].isspace():
            found.append((f"{token.stem} {after.stem}", f"{token.norm} {after.norm}"))
    return found


def extract_study_pack(
    title: str, raw_text: str, subject: str | None = None
) -> tuple[StudyPack, list[str]]:
    warnings = []
    text = " ".join(raw_text.split())
    if len(text) > MAX_NOTES:
        text = text[:MAX_NOTES]
        warnings.append("Only the first 8,000 characters were used.")
    sentences = [text[s:e].strip() for s, e in sentence_spans(text)]
    sentences = [s for s in sentences if len(content_tokens(tokenize(s))) >= 3]
    per_sentence = [_candidates(s) for s in sentences]

    count: dict[str, int] = {}
    spread: dict[str, int] = {}
    display: dict[str, str] = {}
    for found in per_sentence:
        for key, shown in found:
            count[key] = count.get(key, 0) + 1
            display.setdefault(key, shown)
        for key in {key for key, _ in found}:
            spread[key] = spread.get(key, 0) + 1
    # A word pair only counts as a term when its words never appear apart ("carbon dioxide").
    for key in [k for k in count if " " in k]:
        if count[key] < 2 or any(count.get(part, count[key]) > count[key] for part in key.split()):
            del count[key]

    def weight(key: str) -> float:
        return count[key] * math.log(len(sentences) / spread[key]) + len(display[key]) / 10

    chosen: list[tuple[int, list[str]]] = []
    used: set[str] = set()
    for _ in range(MAX_CONCEPTS):
        best = None
        for index, found in enumerate(per_sentence):
            if any(index == i for i, _ in chosen):
                continue
            fresh = {
                k for k, _ in found if k in count and all(part not in used for part in k.split())
            }
            keys = sorted(fresh, key=lambda k: (-weight(k), k))
            top = []
            for key in keys:
                if not any(part in top for part in key.split()) and not any(
                    key in t.split() for t in top
                ):
                    top.append(key)
                if len(top) == TERMS_PER_CONCEPT:
                    break
            score = sum(weight(k) for k in top)
            if top and (best is None or score > best[0]):
                best = (score, index, top)
        if best is None:
            break
        chosen.append((best[1], best[2]))
        for key in best[2]:
            used.add(key)
            used.update(key.split())
    if len(chosen) < MIN_CONCEPTS:
        raise AppError(
            422,
            "not_enough_notes",
            "These notes are too short to build a check. Paste at least three full sentences "
            "about the lesson, or pick a sample lesson.",
        )
    if len(chosen) < 3:
        warnings.append(
            f"Only {len(chosen)} key ideas were found. Add more notes for a fuller check."
        )

    concepts = []
    for index, keys in sorted(chosen):
        sentence = sentences[index]
        terms = [display[k] for k in keys]
        concept_id = _slug(terms[0])[:56] or "idea"
        if any(c.id == concept_id for c in concepts):
            concept_id = f"{concept_id}-{index}"
        concepts.append(
            ConceptNode(
                id=concept_id,
                label=_short(sentence.rstrip(".!?;"), 100),
                plain_definition=_short(sentence, 300),
                weight=2,
                key_terms=[KeyTerm(term=t) for t in terms],
                micro_check=MicroCheck(
                    prompt=f"What do your notes say about {' and '.join(terms)}?",
                    plain_hint=_short(sentence, 400),
                ),
            )
        )

    links = []
    for sentence in sentences:
        if not CAUSAL.search(sentence.lower()):
            continue
        stems = [t.stem for t in content_tokens(tokenize(sentence))]
        present = set(stems) | {a + b for a, b in zip(stems, stems[1:], strict=False)}
        inside = [c for c in concepts if any(term_key(kt.term) in present for kt in c.key_terms)]
        if len(inside) >= 2 and len(links) < 3:
            cause, effect = inside[0], inside[1]
            if not any(
                x.cause_concept_id == cause.id and x.effect_concept_id == effect.id for x in links
            ):
                links.append(
                    CausalLink(
                        id=f"{cause.id}-to-{effect.id}"[:64].strip("-"),
                        cause_concept_id=cause.id,
                        effect_concept_id=effect.id,
                        description=_short(sentence, 300),
                    )
                )

    digest = hashlib.sha256(text.encode()).hexdigest()[:8]
    pack = StudyPack(
        id=f"notes-{_slug(title)[:40]}-{digest}".replace("--", "-"),
        title=title.strip()[:120] or "My notes",
        subject=(subject or "My notes").strip()[:60] or "My notes",
        reading_level="Learner notes",
        source_text=text,
        concepts=concepts,
        causal_links=links,
        is_synthetic=False,
    )
    return pack, warnings
