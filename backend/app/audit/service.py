import math
import secrets
from typing import Literal

from app.audit.calibration import calibrate
from app.audit.model import (
    AntiGamingFlag,
    Channel,
    ConceptAuditItem,
    RescuedToken,
    RigidBaselineResult,
    SemanticAuditReport,
)
from app.audit.semantic_engine import (
    DOWN,
    UP,
    ConceptGrade,
    Hit,
    grade,
    in_one_sentence,
    misstated,
    reversed_ideas,
    screen,
    statements,
    unsure_words,
    without,
)
from app.normalize.tokenizer import Token, content_tokens, sentence_spans, tokenize
from app.platform.config import RULES_VERSION
from app.repair.relations import relation_verdict
from app.study.model import ConceptNode, StudyPack

Note = Literal["copied", "reversed", "listed"] | None

QUOTE_LIMIT = 160
MAX_RESCUES = 30

FLAG_ADVICE: dict[AntiGamingFlag, str] = {
    "too_short_to_verify": "Your recall is too short to check. Write a few more words about what "
    "you remember.",
    "copied_from_lesson": "Your recall repeats the lesson text almost word for word. Close the "
    "notes and use your own words.",
    "close_to_lesson_wording": "Much of your recall follows the lesson's own wording, so it is "
    "capped at 50%. Say the ideas in your own words to show what you understand.",
    "keyword_list_without_explanation": "You listed key words. Explain how they connect to earn "
    "full credit.",
}


def half_up(value: float) -> int:
    """Round like JavaScript's Math.round, so the offline engine matches."""
    return math.floor(value + 0.5)


def join_words(items: list[str]) -> str:
    if len(items) <= 2:
        return " and ".join(items)
    return f"{', '.join(items[:-1])}, and {items[-1]}"


def _quote(text: str, span: tuple[int, int], hit: Hit) -> str:
    raw = text[span[0] : span[1]]
    sentence = raw.strip()
    if len(sentence) <= QUOTE_LIMIT:
        return sentence
    offset = span[0] + len(raw) - len(raw.lstrip())
    low = max(0, min(hit.start - offset - QUOTE_LIMIT // 2, len(sentence) - QUOTE_LIMIT))
    high = low + QUOTE_LIMIT
    return f"{'…' if low else ''}{sentence[low:high].strip()}{'…' if high < len(sentence) else ''}"


def _rescue(hit: Hit, graded: ConceptGrade, strict: set[tuple[str, str]]) -> RescuedToken:
    return RescuedToken(
        learner_token=hit.surface,
        matched_term=hit.form,
        key_term=hit.key_term,
        concept_id=graded.concept.id,
        rescue_reason=hit.reason,
        rigid_grader_penalized=(graded.concept.id, hit.key_term) not in strict,
    )


def collect_rescues(
    pairs: list[tuple[Hit, ConceptGrade]], strict: set[tuple[str, str]]
) -> list[RescuedToken]:
    """One entry per learner word and key term, in reading order; exact matches are not rescues.

    Capped, so a recall full of typos cannot grow the signed result past its size limit.
    """
    seen: set[tuple[str, str]] = set()
    rescued = []
    for hit, graded in sorted(pairs, key=lambda pair: pair[0].start):
        key = (hit.surface.lower(), hit.key_term)
        if hit.reason != "exact" and key not in seen:
            seen.add(key)
            rescued.append(_rescue(hit, graded, strict))
            if len(rescued) == MAX_RESCUES:
                break
    return rescued


COPIED_FEEDBACK = (
    "This matches the lesson word for word, so it does not count yet. Explain it in your own words."
)


REVERSED_LEAD = "Check this idea: your answer goes against the lesson."


def reversed_feedback(definition: str) -> str:
    return f"{REVERSED_LEAD} {definition}"


def _evidence(hits: tuple[Hit, ...]) -> Hit | None:
    """First hit of the sentence that holds the most of this idea's key terms."""
    terms: dict[int, set[str]] = {}
    for hit in hits:
        terms.setdefault(hit.sentence, set()).add(hit.key_term)
    if not terms:
        return None
    best = max(terms, key=lambda sentence: (len(terms[sentence]), -sentence))
    return next(hit for hit in hits if hit.sentence == best)


def _feedback(graded: ConceptGrade, rescued: list[RescuedToken], note: Note) -> str:
    if note == "copied":
        return COPIED_FEEDBACK
    if note == "reversed":
        return reversed_feedback(graded.concept.plain_definition)
    if note == "listed" and not graded.missing:
        return (
            "You named the key terms of this idea. Now explain it in a sentence: "
            f"{graded.concept.micro_check.prompt}"
        )
    if graded.missing and not graded.covered:
        return f"Not in your recall yet. {graded.concept.plain_definition}"
    if graded.missing:
        # A question, not a list of words to add: naming the missing term invites stuffing it in.
        return (
            f"You mentioned {join_words(list(graded.covered))}. Part of this idea is still missing. "
            f"Ask yourself: {graded.concept.micro_check.prompt}"
        )
    if rescued:
        return f"You used the key terms of this idea. Marrow read “{rescued[0].learner_token}” as “{rescued[0].matched_term}”."
    return "You used the key terms of this idea."


def concept_item(
    graded: ConceptGrade,
    strict: set[tuple[str, str]],
    text: str,
    spans: list[tuple[int, int]],
    note: Note = None,
) -> ConceptAuditItem:
    rescued = collect_rescues([(hit, graded) for hit in graded.hits], strict)
    first = _evidence(graded.hits)
    status = "mastered" if not graded.missing else "partial" if graded.covered else "blind_spot"
    if status == "mastered" and note == "listed":
        # A list or a few loose words shows the terms, not the idea: it stays open for practice.
        status = "partial"
    return ConceptAuditItem(
        concept_id=graded.concept.id,
        label=graded.concept.label,
        weight=graded.concept.weight,
        status=status,
        earned_ratio=half_up(graded.earned * 100) / 100,
        matched_terms=list(graded.covered),
        missing_terms=list(graded.missing),
        evidence_quote=_quote(text, spans[first.sentence], first) if first else None,
        rescued_tokens=rescued,
        plain_feedback=_feedback(graded, rescued, note),
        conflict=note == "reversed",
    )


COPIED_VERDICT = "Not compared word by word: this recall matches the lesson text."


def _unique(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))


def _verdict(penalized: list[str], matched: bool) -> str:
    if not penalized and not matched:
        return "No key terms from the answer key were found in this recall."
    if not penalized:
        return "No spelling penalties: the key terms you wrote match the answer key exactly."
    words = ", ".join(f"“{p}”" for p in penalized[:5])
    more = f" and {len(penalized) - 5} more" if len(penalized) > 5 else ""
    noun = "word" if len(penalized) == 1 else "words"
    return f"Marked {len(penalized)} misspelled or translated {noun} as missing: {words}{more}."


def _tts(
    pack: StudyPack,
    items: list[ConceptAuditItem],
    meaning: int,
    rigid: int,
    flags: list[AntiGamingFlag],
) -> str:
    mastered = sum(item.status == "mastered" for item in items)
    lines = [
        f"Marrow found the key terms of {mastered} of {len(items)} ideas, "
        f"for a score of {meaning} percent.",
        f"A strict spelling grader would give {rigid} percent.",
    ]
    # The question, never the label: the label of an open idea is its answer.
    gaps = [
        concept.micro_check.prompt
        for item in items
        if item.status != "mastered" and (concept := pack.concept(item.concept_id))
    ]
    if flags:
        lines.append(FLAG_ADVICE[flags[0]])
    elif gaps:
        lines.append(f"Next, answer this question: {gaps[0]}")
    return " ".join(lines)


def _reads_a_direction(concept: ConceptNode) -> bool:
    return any(
        len(stems := [t.stem for t in content_tokens(tokenize(kt.term))]) == 1
        and stems[0] in UP | DOWN
        for kt in concept.key_terms
    )


def _against_rules(
    pack: StudyPack, text: str, said: list[Token], graded: tuple[ConceptGrade, ...]
) -> set[str]:
    """Ideas a sentence states against the rule their practice question is checked with:
    "Glycolysis happens in the mitochondria" is not where the energy is released.

    Read in the fewest statements of a sentence that hold every key term of the idea: in
    "Congress makes laws and the courts interpret them" the courts make nothing. Only a
    contradiction counts: words the rule does not check leave the idea to its key terms. Ideas
    the recall reads another way are left to that reading: a direction ("less
    current") to reversed_ideas, counted products to misstated, since their rules assume the
    question's own setting.
    """
    sentences: dict[int, list[Token]] = {}
    for token in said:
        sentences.setdefault(token.sentence, []).append(token)
    part = {
        t.start: p
        for words in sentences.values()
        for t, p in zip(words, statements(words), strict=True)
    }
    found = set()
    for g in graded:
        concept = g.concept
        if concept.counts or _reads_a_direction(concept):
            continue
        terms: dict[tuple[int, int], set[str]] = {}
        for hit in g.hits:
            terms.setdefault((hit.sentence, part[hit.start]), set()).add(hit.key_term)
        for sentence, first in terms:
            held: set[str] = set()
            for at, named in terms.items():
                if at[0] != sentence or at[1] < first:
                    continue
                held |= named
                if len(held) == len(concept.key_terms):
                    window = [t for t in sentences[sentence] if first <= part[t.start] <= at[1]]
                    if (
                        relation_verdict(pack.id, concept.id, list(graded), window, text)
                        == "against"
                    ):
                        found.add(concept.id)
                    break
    return found


def audit_recall(
    pack: StudyPack, recall_text: str, channel: Channel, jol_confidence: int
) -> SemanticAuditReport:
    tokens = tokenize(recall_text)
    # "I do not know what glycolysis means" names a term and states nothing.
    unsure = unsure_words(tokens, recall_text)
    said = [t for t in tokens if t.start not in unsure]
    marrow = grade(pack, recall_text, said, "marrow")
    # A backwards idea earns nothing from either grader, so the comparison stays fair.
    # Before backwards ideas are blanked, so their key terms still count as written.
    hits = [(h.start, h.end) for g in marrow.concepts for h in g.hits]
    flags, cap = screen(pack, recall_text, tokens, hits)
    backwards = reversed_ideas(marrow.concepts, said)
    backwards |= misstated(pack, recall_text, said, marrow.concepts)
    backwards |= _against_rules(pack, recall_text, said, marrow.concepts)
    backwards |= {g.concept.id for g in marrow.concepts if g.denied}
    rigid = without(in_one_sentence(grade(pack, recall_text, said, "rigid"), said), backwards)
    marrow = without(in_one_sentence(marrow, said), backwards)
    copied = "copied_from_lesson" in flags
    if copied:
        # Pasted text proves nothing: no idea counts as recalled, so each one is reviewed again.
        everything = {c.id for c in pack.concepts}
        rigid, marrow = without(rigid, everything), without(marrow, everything)
    rigid_score = min(half_up(rigid.score), cap)
    meaning = min(half_up(marrow.score), cap)

    strict = {(g.concept.id, term) for g in rigid.concepts for term in g.covered}
    spans = sentence_spans(recall_text)
    items = [
        concept_item(
            g,
            strict,
            recall_text,
            spans,
            "copied"
            if copied
            else "reversed"
            if g.concept.id in backwards
            else "listed"
            if flags
            else None,
        )
        for g in marrow.concepts
    ]

    rescued = collect_rescues([(hit, g) for g in marrow.concepts for hit in g.hits], strict)
    penalized = _unique([r.learner_token for r in rescued if r.rigid_grader_penalized])
    matched = _unique([t for g in rigid.concepts for t in g.covered])

    return SemanticAuditReport(
        audit_id=secrets.token_hex(6),
        study_pack_id=pack.id,
        study_pack_title=pack.title,
        channel=channel,
        rigid_baseline=RigidBaselineResult(
            score=rigid_score,
            matched_exact_terms=matched,
            penalized_tokens=penalized,
            verdict_summary=COPIED_VERDICT if copied else _verdict(penalized, bool(matched)),
        ),
        meaning_score=meaning,
        fairness_recovery_delta=meaning - rigid_score,
        rescued_tokens=rescued,
        concept_results=items,
        blind_spot_ids=[item.concept_id for item in items if item.status == "blind_spot"],
        # A copied, keyword-only or backwards answer explains nothing, so no link is claimed.
        causal_links_matched=[] if flags or backwards else list(marrow.links),
        calibration=calibrate(jol_confidence, meaning),
        anti_gaming_flags=flags,
        tts_summary=_tts(pack, items, meaning, rigid_score, flags),
        rules_version=RULES_VERSION,
    )
