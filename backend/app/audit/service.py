import math
import secrets

from app.audit.calibration import calibrate
from app.audit.model import (
    AntiGamingFlag,
    Channel,
    ConceptAuditItem,
    RescuedToken,
    RigidBaselineResult,
    SemanticAuditReport,
)
from app.audit.semantic_engine import ConceptGrade, Hit, grade, screen
from app.normalize.tokenizer import sentence_spans, tokenize
from app.platform.config import RULES_VERSION
from app.study.model import StudyPack

QUOTE_LIMIT = 160
MAX_RESCUES = 30

FLAG_ADVICE: dict[AntiGamingFlag, str] = {
    "too_short_to_verify": "Your recall is too short to check. Write at least one full sentence "
    "about what you remember.",
    "copied_from_lesson": "Your recall matches the lesson text word for word. Close the notes and "
    "use your own words.",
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


def _feedback(graded: ConceptGrade, rescued: list[RescuedToken]) -> str:
    if graded.missing and not graded.covered:
        return f"Not in your recall yet. {graded.concept.plain_definition}"
    if graded.missing:
        return (
            f"You mentioned {join_words(list(graded.covered))}. "
            f"Add {join_words(list(graded.missing))} to complete this idea."
        )
    if rescued:
        return f"You explained this. Marrow read “{rescued[0].learner_token}” as “{rescued[0].matched_term}”."
    return "You explained this clearly."


def concept_item(
    graded: ConceptGrade, strict: set[tuple[str, str]], text: str, spans: list[tuple[int, int]]
) -> ConceptAuditItem:
    rescued = collect_rescues([(hit, graded) for hit in graded.hits], strict)
    first = graded.hits[0] if graded.hits else None
    status = "mastered" if not graded.missing else "partial" if graded.covered else "blind_spot"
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
        plain_feedback=_feedback(graded, rescued),
    )


def _unique(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))


def _verdict(penalized: list[str]) -> str:
    if not penalized:
        return "No spelling penalties: every key term matched the answer key exactly."
    words = ", ".join(f"“{p}”" for p in penalized[:5])
    more = f" and {len(penalized) - 5} more" if len(penalized) > 5 else ""
    noun = "word" if len(penalized) == 1 else "words"
    return f"Marked {len(penalized)} misspelled or translated {noun} as missing: {words}{more}."


def _tts(
    items: list[ConceptAuditItem], meaning: int, rigid: int, flags: list[AntiGamingFlag]
) -> str:
    mastered = sum(item.status == "mastered" for item in items)
    lines = [
        f"Marrow found {mastered} of {len(items)} key ideas fully explained, "
        f"for a meaning score of {meaning} percent.",
        f"A strict spelling grader would give {rigid} percent.",
    ]
    gaps = [item.label for item in items if item.status != "mastered"]
    if flags:
        lines.append(FLAG_ADVICE[flags[0]])
    elif gaps:
        lines.append(f"Next, practice this idea: {gaps[0]}.")
    return " ".join(lines)


def audit_recall(
    pack: StudyPack, recall_text: str, channel: Channel, jol_confidence: int
) -> SemanticAuditReport:
    tokens = tokenize(recall_text)
    rigid = grade(pack, recall_text, tokens, "rigid")
    marrow = grade(pack, recall_text, tokens, "marrow")
    flags, cap = screen(pack, recall_text, tokens)
    rigid_score = min(half_up(rigid.score), cap)
    meaning = min(half_up(marrow.score), cap)

    strict = {(g.concept.id, term) for g in rigid.concepts for term in g.covered}
    spans = sentence_spans(recall_text)
    items = [concept_item(g, strict, recall_text, spans) for g in marrow.concepts]

    rescued = collect_rescues([(hit, g) for g in marrow.concepts for hit in g.hits], strict)
    penalized = _unique([r.learner_token for r in rescued if r.rigid_grader_penalized])

    return SemanticAuditReport(
        audit_id=secrets.token_hex(6),
        study_pack_id=pack.id,
        study_pack_title=pack.title,
        channel=channel,
        rigid_baseline=RigidBaselineResult(
            score=rigid_score,
            matched_exact_terms=_unique([t for g in rigid.concepts for t in g.covered]),
            penalized_tokens=penalized,
            verdict_summary=_verdict(penalized),
        ),
        meaning_score=meaning,
        fairness_recovery_delta=meaning - rigid_score,
        rescued_tokens=rescued,
        concept_results=items,
        blind_spot_ids=[item.concept_id for item in items if item.status == "blind_spot"],
        # A copied or keyword-only answer explains nothing, so no link is claimed.
        causal_links_matched=[] if flags else list(marrow.links),
        calibration=calibrate(jol_confidence, meaning),
        anti_gaming_flags=flags,
        tts_summary=_tts(items, meaning, rigid_score, flags),
        rules_version=RULES_VERSION,
    )
