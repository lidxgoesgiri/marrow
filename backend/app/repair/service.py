"""Immediate blind-spot micro-repair, graded with the same forgiving matcher."""

from datetime import date, timedelta

from app.audit.envelope import RepairState, SealedAudit
from app.audit.model import ConceptStatus
from app.audit.semantic_engine import grade
from app.audit.service import collect_rescues, half_up, join_words
from app.normalize.tokenizer import content_tokens, tokenize
from app.platform.apperr import AppError
from app.repair.model import RepairAnswer, RepairOutcome, SpacedReviewItem
from app.study.model import ConceptNode

REVIEW_DAYS = (3, 7)
COPY_MIN_WORDS = 6


def _status(concept: ConceptNode, covered: list[str]) -> ConceptStatus:
    if len(covered) == len(concept.key_terms):
        return "mastered"
    return "partial" if covered else "blind_spot"


def _copies_the_lesson(answer: str, concept: ConceptNode, source_text: str) -> bool:
    words = [t.norm for t in tokenize(answer)]
    if len(words) < COPY_MIN_WORDS:
        return False
    phrase = f" {' '.join(words)} "
    for reference in (concept.micro_check.plain_hint, concept.plain_definition, source_text):
        if phrase in f" {' '.join(t.norm for t in tokenize(reference))} ":
            return True
    return False


def _feedback(concept: ConceptNode, covered: list[str], rescued: list) -> str:
    missing = [kt.term for kt in concept.key_terms if kt.term not in covered]
    if not missing:
        fixed = "Fixed. You now cover every part of this idea."
        if rescued:
            return (
                f"{fixed} Marrow read “{rescued[0].learner_token}” as “{rescued[0].matched_term}”."
            )
        return fixed
    if covered:
        return (
            f"Closer. Still missing: {join_words(missing)}. Hint: {concept.micro_check.plain_hint}"
        )
    return f"Not yet. Hint: {concept.micro_check.plain_hint}"


def apply_repairs(
    sealed: SealedAudit, answers: list[RepairAnswer]
) -> tuple[SealedAudit, list[RepairOutcome]]:
    pack, report = sealed.pack, sealed.report
    original = {item.concept_id: list(item.matched_terms) for item in report.concept_results}
    covered = {cid: terms + sealed.repair.covered.get(cid, []) for cid, terms in original.items()}
    outcomes = []
    for answer in answers:
        concept = pack.concept(answer.concept_id)
        if concept is None:
            raise AppError(
                422, "unknown_concept", f"This lesson has no idea called '{answer.concept_id}'."
            )
        before = _status(concept, covered[concept.id])
        tokens = tokenize(answer.answer_text)
        rescued = []
        if sum(len(w.norm) >= 2 for w in content_tokens(tokens)) < 2:
            feedback = "Write a few words about this idea, then check again."
        elif _copies_the_lesson(answer.answer_text, concept, pack.source_text):
            feedback = "That matches the hint word for word. Try saying it in your own words."
        else:
            found = next(
                g
                for g in grade(pack, answer.answer_text, tokens, "marrow").concepts
                if g.concept.id == concept.id
            )
            strict = next(
                g
                for g in grade(pack, answer.answer_text, tokens, "rigid").concepts
                if g.concept.id == concept.id
            )
            covered[concept.id] = [
                kt.term
                for kt in concept.key_terms
                if kt.term in covered[concept.id] or kt.term in found.covered
            ]
            rescued = collect_rescues(
                [(hit, found) for hit in found.hits], {(concept.id, t) for t in strict.covered}
            )
            feedback = _feedback(concept, covered[concept.id], rescued)
        outcomes.append(
            RepairOutcome(
                concept_id=concept.id,
                label=concept.label,
                repaired=_status(concept, covered[concept.id]) == "mastered"
                and before != "mastered",
                status_before=before,
                status_after=_status(concept, covered[concept.id]),
                matched_terms=list(covered[concept.id]),
                missing_terms=[
                    kt.term for kt in concept.key_terms if kt.term not in covered[concept.id]
                ],
                rescued_tokens=rescued,
                feedback=feedback,
            )
        )

    total = sum(c.weight for c in pack.concepts)
    extra = sum(
        c.weight * (len(covered[c.id]) - len(original[c.id])) / len(c.key_terms)
        for c in pack.concepts
    )
    updated = min(100, report.meaning_score + half_up(100 * extra / total))
    state = RepairState(
        covered={
            cid: [t for t in terms if t not in original[cid]] for cid, terms in covered.items()
        },
        updated_score=updated,
        score_gain=updated - report.meaning_score,
        repaired_ids=[
            c.id
            for c in pack.concepts
            if _status(c, original[c.id]) != "mastered" and _status(c, covered[c.id]) == "mastered"
        ],
    )
    return sealed.model_copy(update={"repair": state}), outcomes


def spaced_reviews(sealed: SealedAudit, today: date) -> list[SpacedReviewItem]:
    """Revisit every idea that was not mastered at first recall, repaired or not, at H+3 and H+7."""
    weak = [item for item in sealed.report.concept_results if item.status != "mastered"]
    items = []
    for days in REVIEW_DAYS:
        for item in weak:
            concept = sealed.pack.concept(item.concept_id)
            items.append(
                SpacedReviewItem(
                    concept_id=item.concept_id,
                    label=item.label,
                    prompt=concept.micro_check.prompt if concept else item.label,
                    interval_days=days,
                    due_date=(today + timedelta(days=days)).isoformat(),
                )
            )
    return items
