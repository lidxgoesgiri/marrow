"""Immediate blind-spot micro-repair, graded with the same forgiving matcher."""

from datetime import date, timedelta

from app.audit.envelope import RepairState, SealedAudit
from app.audit.model import ConceptStatus
from app.audit.semantic_engine import (
    ARTICLES,
    copied_from_lesson,
    grade,
    misstated,
    reversed_ideas,
    weighted_percent,
)
from app.audit.service import collect_rescues, half_up, reversed_feedback
from app.normalize.tokenizer import content_tokens, tokenize
from app.platform.apperr import AppError
from app.repair.model import RepairAnswer, RepairOutcome, SpacedReviewItem
from app.study.model import ConceptNode

REVIEW_DAYS = (3, 7)
# A shorter sentence cannot be told from the learner's own words.
COPY_MIN_WORDS = 8
LISTED_FEEDBACK = (
    "Those are key words of this idea. Now say it as a full sentence, "
    "the way you would explain it to a friend."
)


def _status(concept: ConceptNode, covered: list[str], unexplained: bool = False) -> ConceptStatus:
    if len(covered) == len(concept.key_terms) and not unexplained:
        return "mastered"
    return "partial" if covered else "blind_spot"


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
        return f"Closer. Part of this idea is still missing. Hint: {concept.micro_check.plain_hint}"
    return f"Not yet. Hint: {concept.micro_check.plain_hint}"


def apply_repairs(
    sealed: SealedAudit, answers: list[RepairAnswer]
) -> tuple[SealedAudit, list[RepairOutcome]]:
    pack, report = sealed.pack, sealed.report
    original = {item.concept_id: list(item.matched_terms) for item in report.concept_results}
    covered = {cid: terms + sealed.repair.covered.get(cid, []) for cid, terms in original.items()}
    # Ideas whose terms were all there at first, but only as a list or in too few words.
    listed = {
        item.concept_id
        for item in report.concept_results
        if item.status != "mastered" and not item.missing_terms
    }
    unexplained = listed - set(sealed.repair.explained)
    outcomes = []
    for answer in answers:
        concept = pack.concept(answer.concept_id)
        if concept is None:
            raise AppError(
                422, "unknown_concept", f"This lesson has no idea called '{answer.concept_id}'."
            )
        before = _status(concept, covered[concept.id], concept.id in unexplained)
        tokens = tokenize(answer.answer_text)
        rescued = []
        if sum(len(w.norm) >= 2 for w in content_tokens(tokens)) < 2:
            feedback = "Write a few words about this idea, then check again."
        elif copied_from_lesson(pack, tokens, min_tokens=COPY_MIN_WORDS):
            feedback = "That matches the hint word for word. Try saying it in your own words."
        else:
            graded = grade(pack, answer.answer_text, tokens, "marrow").concepts
            found = next(g for g in graded if g.concept.id == concept.id)
            strict = next(
                g
                for g in grade(pack, answer.answer_text, tokens, "rigid").concepts
                if g.concept.id == concept.id
            )
            single = {h.start for g in graded for h in g.hits if " " not in h.surface.strip()}
            conflict = found.denied or concept.id in (
                reversed_ideas(graded, tokens) | misstated(pack, tokens)
            )
            if conflict:
                feedback = reversed_feedback(concept.plain_definition)
            elif all(t.start in single or t.norm in ARTICLES for t in tokens):
                feedback = LISTED_FEEDBACK
            else:
                # The question already names some terms ("...in the cytoplasm?"): an answer
                # that adds something of its own does not have to repeat them.
                asked = next(
                    g
                    for g in grade(
                        pack,
                        concept.micro_check.prompt,
                        tokenize(concept.micro_check.prompt),
                        "marrow",
                    ).concepts
                    if g.concept.id == concept.id
                ).covered
                shown = set(found.covered)
                if shown - set(asked):
                    shown |= set(asked)
                if found.covered:
                    unexplained.discard(concept.id)
                covered[concept.id] = [
                    kt.term
                    for kt in concept.key_terms
                    if kt.term in covered[concept.id] or kt.term in shown
                ]
                rescued = collect_rescues(
                    [(hit, found) for hit in found.hits],
                    {(concept.id, t) for t in strict.covered},
                )
                feedback = _feedback(concept, covered[concept.id], rescued)
        outcomes.append(
            RepairOutcome(
                concept_id=concept.id,
                label=concept.label,
                repaired=_status(concept, covered[concept.id], concept.id in unexplained)
                == "mastered"
                and before != "mastered",
                status_before=before,
                status_after=_status(concept, covered[concept.id], concept.id in unexplained),
                matched_terms=list(covered[concept.id]),
                missing_terms=[
                    kt.term for kt in concept.key_terms if kt.term not in covered[concept.id]
                ],
                rescued_tokens=rescued,
                feedback=feedback,
            )
        )

    # Round each total once, so a repaired score equals a fresh audit with the same terms.
    before = half_up(
        weighted_percent((c.weight, len(original[c.id]), len(c.key_terms)) for c in pack.concepts)
    )
    after = half_up(
        weighted_percent((c.weight, len(covered[c.id]), len(c.key_terms)) for c in pack.concepts)
    )
    updated = min(100, report.meaning_score + after - before)
    state = RepairState(
        covered={
            cid: [t for t in terms if t not in original[cid]] for cid, terms in covered.items()
        },
        updated_score=updated,
        score_gain=updated - report.meaning_score,
        repaired_ids=[
            c.id
            for c in pack.concepts
            if _status(c, original[c.id], c.id in listed) != "mastered"
            and _status(c, covered[c.id], c.id in unexplained) == "mastered"
        ],
        explained=sorted(listed - unexplained),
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
