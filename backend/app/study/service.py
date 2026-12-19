"""Turn pasted notes into a StudyPack answer key, deterministically and offline.

One concept per chosen sentence; its key terms are the sentence's most
distinctive words (frequent in the notes, but not in every sentence).
"""

import hashlib
import math
import re
from collections.abc import Container

from app.audit.semantic_engine import CAUSAL_WORDS
from app.normalize.bilingual import translate
from app.normalize.tokenizer import (
    Token,
    content_tokens,
    sentence_spans,
    stem,
    term_key,
    tokenize,
)
from app.platform.apperr import AppError
from app.study.model import CausalLink, ConceptNode, KeyTerm, MicroCheck, StudyPack

MAX_NOTES = 8000
# The longest paste the API takes. A file is cut here too, before any work on its words.
MAX_RAW_NOTES = 20_000
MAX_CONCEPTS = 5
# Key terms are at most 60 characters; two side-by-side words of 29 still fit.
MAX_TERM_WORD = 29
MIN_CONCEPTS = 2
TERMS_PER_CONCEPT = 2
# A line this long that goes on in lowercase was cut at the page edge, as in text from a PDF.
WRAP_WIDTH = 50
BLANK = "[blank]"
# Everyday words that make weak key terms even though they are not function words.
WEAK_WORDS = frozenset(
    """
    across always another around away back became become becomes becoming best better big came
    come comes day days different done each even every example first found give given gives going
    good great help helps high important keep keeps know known large later less little long look
    made main make makes many means more most much need needs new next now number often old one
    other others part parts people place put said see seen several show shows side small something
    sometimes start still take takes think three time times today together turn turns two up use
    used uses using want ways within without work works year years
    """
    # Words for any lesson's parts and steps, which name no idea of their own: the "process" in
    # "a process called transpiration", the "product" in "by-product".
    """
    amount amounts area areas basic form forms formed forming kind kinds land material materials
    molecule molecules process processes product products result results stage stages step steps
    substance substances type types
    almost especially finally mainly mostly nearly partly quickly slowly usually
    bagian bahan bentuk berbentuk biasanya cara daratan hal hasil jenis jumlah langkah macam
    membentuk molekul proses sebagian tahap tahapan terbentuk terutama zat
    cantidad etapa etapas forma formas molecula moleculas paso pasos proceso procesos producto
    productos resultado resultados sustancia tipo tipos
    """.split()
)
# Words a noun comes after. Not "to": in notes it is mostly followed by a verb ("to move").
NOUN_CUES = frozenset(
    """
    a an the this that these those of in into on onto at by for from with without and or as own
    their its our your my his her some many much more most few several each every all any both no
    than about between through under over within called
    """
    # Indonesian
    """
    di ke dari pada dalam dengan oleh tentang antara melalui tanpa dan atau serta adalah ialah
    yaitu merupakan menjadi sebagai sebuah seorang suatu setiap semua beberapa disebut
    """
    # Spanish
    """
    el la los las un una unos unas de del al en con por sin y o llamado llamada
    """.split()
)
# A word right before one of these acts on it, so it is a verb: "spends it", "drives the current".
OBJECT_STARTS = frozenset("the a an this these those its their it them itself themselves".split())
LIST_MARK = re.compile("^[-*•·‣◦–—] ")


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def _short(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0]
    return f"{cut}…"


def _candidates(sentence: str) -> list[tuple[str, str]]:
    """(key, display) for noun-like words and for word pairs written side by side ("carbon dioxide").

    shortcut: "noun-like" means first word, right after an article or preposition ("called"
    too), or after a comma that continues a list of nouns; never a word right before "the" or
    "it". No part-of-speech model; good enough to keep verbs such as "captures" or "spends it"
    out of answer keys.
    """
    tokens = tokenize(sentence)

    def fits(token: Token) -> bool:
        # Two or three letters only when written as an acronym or a formula: ATP, pH, CO2.
        short = 2 <= len(token.norm) <= 3 and bool(
            re.search("[0-9]", token.norm) or re.search("[A-Z]", token.surface[1:])
        )
        return (
            not token.stop
            and (4 <= len(token.norm) <= MAX_TERM_WORD or short)
            and not token.norm.isdigit()
            and token.norm not in WEAK_WORDS
            and token.stem not in WEAK_WORDS
        )

    noun_like: list[bool] = []
    for i, token in enumerate(tokens):
        gap = sentence[tokens[i - 1].end : token.start] if i else ""
        cue = tokens[i - 1].norm if i else ""
        noun_like.append(
            i == 0
            # "That" right after a noun starts a verb: "cells that contain chlorophyll".
            or (cue in NOUN_CUES and not (cue == "that" and i >= 2 and noun_like[i - 2]))
            or any(mark in gap for mark in ":;(")
            # After a comma only in a list of nouns: not in "to move, grow, and repair".
            or ("," in gap and noun_like[i - 1])
        )

    found = []
    for i, token in enumerate(tokens):
        after = tokens[i + 1] if i + 1 < len(tokens) else None
        joined = after is not None and sentence[token.end : after.start].isspace()
        if not (fits(token) and noun_like[i]) or (joined and after.norm in OBJECT_STARTS):
            continue
        found.append((token.stem, token.norm))
        if joined and fits(after):
            found.append((f"{token.stem} {after.stem}", f"{token.norm} {after.norm}"))
    return found


def _lines(raw_text: str) -> str:
    """Spaces tidied, one note per line; a paragraph wrapped at the page edge joins back up."""
    parts: list[str] = []
    for row in raw_text.splitlines():
        line = " ".join(row.split())
        if not line:
            continue
        if parts:
            wrapped = len(parts[-1]) >= WRAP_WIDTH and "a" <= line[0] <= "z"
            parts.append(" " if wrapped else "\n")
        parts.append(line)
    return "".join(parts)


def _blanks(sentence: str, tokens: list[Token], hidden: Container[str]) -> list[list[int]]:
    """The tokens each blank hides: key-term words, words side by side sharing one blank."""
    blanks: list[list[int]] = []
    for i, token in enumerate(tokens):
        if token.stem not in hidden:
            continue
        if blanks and sentence[tokens[blanks[-1][-1]].end : token.start].isspace():
            blanks[-1].append(i)
        else:
            blanks.append([i])
    return blanks


def _gapped(sentence: str, keys: list[str]) -> tuple[str, list[str]]:
    """The sentence with each key-term word shown as a blank (words side by side share one),
    and the first letter of the word in each blank."""
    tokens = tokenize(sentence)
    parts: list[str] = []
    letters: list[str] = []
    end = 0
    for blank in _blanks(sentence, tokens, {part for key in keys for part in key.split()}):
        parts += [sentence[end : tokens[blank[0]].start], BLANK]
        letters.append(tokens[blank[0]].norm[:1])
        end = tokens[blank[-1]].end
    return "".join(parts) + sentence[end:], letters


def fill_in_blanks(concept: ConceptNode) -> list[tuple[str | None, str | None, list[str]]]:
    """Each blank of a fill-in question from notes: the word before it and the word after it
    (None at either end of the sentence), and the key terms it hides."""
    sentence = concept.plain_definition
    tokens = tokenize(sentence)
    hidden = {stem(word): kt.term for kt in concept.key_terms for word in kt.term.split()}
    found = []
    for blank in _blanks(sentence, tokens, hidden):
        first, last = blank[0], blank[-1]
        found.append(
            (
                tokens[first - 1].norm if first else None,
                tokens[last + 1].norm if last + 1 < len(tokens) else None,
                list(dict.fromkeys(hidden[tokens[i].stem] for i in blank)),
            )
        )
    return found


def _clue(letters: list[str]) -> str:
    """A hint for a fill-in question that leaves the answer to the learner."""
    quoted = [f"“{letter}”" for letter in letters]
    if len(quoted) == 1:
        return f"The missing word starts with {quoted[0]}."
    return f"The missing words start with {', '.join(quoted[:-1])} and {quoted[-1]}."


def _causal(tokens: list[Token]) -> bool:
    """A cause-and-effect word, read the way the grader reads one: "because", "karena"."""
    words = {t.norm for t in tokens} | {t.stem for t in tokens}
    return not CAUSAL_WORDS.isdisjoint(words | {translate(t.norm) for t in tokens})


def extract_study_pack(
    title: str, raw_text: str, subject: str | None = None
) -> tuple[StudyPack, list[str]]:
    warnings = []
    text = _lines(raw_text[:MAX_RAW_NOTES])
    if len(text) > MAX_NOTES or raw_text[MAX_RAW_NOTES:].strip():
        text = text[:MAX_NOTES]
        warnings.append("Only the first 8,000 characters were used.")
    sentences = [LIST_MARK.sub("", text[s:e].strip()) for s, e in sentence_spans(text)]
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
        cloze, letters = _gapped(sentence, keys)
        concepts.append(
            ConceptNode(
                id=concept_id,
                label=_short(sentence.rstrip(".!?;"), 100),
                plain_definition=_short(sentence, 300),
                weight=2,
                key_terms=[KeyTerm(term=t) for t in terms],
                micro_check=MicroCheck(
                    # Asks for the key terms without giving them away, and so does the hint.
                    prompt=f"What is missing here? Answer in your own words: “{_short(cloze, 240)}”",
                    plain_hint=_clue(letters),
                ),
            )
        )

    links = []
    for sentence in sentences:
        tokens = tokenize(sentence)
        if not _causal(tokens):
            continue
        stems = [t.stem for t in content_tokens(tokens)]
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
