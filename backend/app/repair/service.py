"""Immediate blind-spot micro-repair, graded with the same forgiving matcher."""

from datetime import date, timedelta

from app.audit.envelope import RepairState, SealedAudit
from app.audit.model import ConceptStatus
from app.audit.semantic_engine import (
    ARTICLES,
    ConceptGrade,
    answers_question,
    copied_from_lesson,
    grade,
    lesson_pieces,
    misstated,
    reversed_ideas,
    unsure_sentences,
    weighted_percent,
)
from app.audit.service import collect_rescues, half_up, reversed_feedback
from app.normalize.bilingual import translate
from app.normalize.compare import classify
from app.normalize.tokenizer import Token, content_tokens, sentence_spans, tokenize
from app.platform.apperr import AppError
from app.repair.model import RepairAnswer, RepairOutcome, SpacedReviewItem
from app.repair.relations import answers_relation
from app.study.model import ConceptNode, StudyPack
from app.study.service import BLANK

REVIEW_DAYS = (3, 7)
# A shorter sentence cannot be told from the learner's own words.
COPY_MIN_WORDS = 8
# A hint sentence this long, copied whole, is not the learner's own words either.
HINT_COPY_WORDS = 5
LISTED_FEEDBACK = (
    "Those are key words of this idea. Now say it as a full sentence, "
    "the way you would explain it to a friend."
)


def _status(concept: ConceptNode, covered: list[str], unexplained: bool = False) -> ConceptStatus:
    if len(covered) == len(concept.key_terms) and not unexplained:
        return "mastered"
    return "partial" if covered else "blind_spot"


# Words that say the learner met a term, not what it does: "I remember the mitochondria".
FILLER = frozenset("i we remember recall know think like saya aku ingat tahu".split())
# Words that point back at what the question is about: "It pushes the current".
REFERS = frozenset(
    "it its they them their this these those ini itu dia mereka ella ellos esto eso".split()
)
UNSURE_FEEDBACK = "That is fine. Open the hint, read it once, then say the idea in your own words."
NAMED_FEEDBACK = "You named a key term. Now answer the question in a sentence: {prompt}"


def _copies_hint(pack: StudyPack, concept: ConceptNode, tokens: list[Token]) -> bool:
    """The answer holds a whole sentence of the hint. A sentence that is also a key-idea label
    does not count: the app shows the labels to be remembered."""
    said = f" {' '.join(t.norm for t in tokens)} "
    labels = {" ".join(t.norm for t in tokenize(c.label)) for c in pack.concepts}
    hint = concept.micro_check.plain_hint
    for start, end in sentence_spans(hint):
        norms = [t.norm for t in tokenize(hint[start:end])]
        line = " ".join(norms)
        if len(norms) >= HINT_COPY_WORDS and line not in labels and f" {line} " in said:
            return True
    return False


def _about_the_question(
    pack: StudyPack,
    concept: ConceptNode,
    asked: tuple[str, ...],
    said: list[Token],
    graded: tuple[ConceptGrade, ...],
) -> bool:
    """The answer points back at what the question names ("It pushes the current") or keeps to
    the lesson's words. "My dog runs in the park" does not say what the executive branch does."""
    named = {
        t.stem
        for kt in concept.key_terms
        if kt.term in asked
        for phrase in (kt.term, *kt.aliases)
        for t in content_tokens(tokenize(phrase))
    }
    if any(t.norm in REFERS or t.stem in named for t in said):
        return True
    known = {t.stem for piece in lesson_pieces(pack) for t in tokenize(piece)}
    spans = [(h.start, h.end) for g in graded for h in g.hits]
    return all(
        t.norm in ARTICLES
        or t.norm in FILLER
        or t.stem in known
        or translate(t.norm)
        or any(start <= t.start < end for start, end in spans)
        or any(classify(t.stem, word) for word in known)
        for t in content_tokens(said)
    )


def _feedback(concept: ConceptNode, after: ConceptStatus, found: bool, rescued: list) -> str:
    """Words for a decision already made: A match only when the idea is closed."""
    if after == "mastered":
        fixed = "Your answer matches the lesson check."
        if rescued:
            return (
                f"{fixed} Marrow read “{rescued[0].learner_token}” as “{rescued[0].matched_term}”."
            )
        return fixed
    if found and after == "partial":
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
        # A fill-in answer repeats the words around the blanks; only what fills them can be a copy.
        own = tokens
        if BLANK in concept.micro_check.prompt:
            shown = {t.norm for t in tokenize(concept.micro_check.prompt)}
            own = [t for t in tokens if t.norm not in shown]
        rescued = []
        if sum(len(w.norm) >= 2 for w in content_tokens(tokens)) < 2:
            feedback = "Write a few words about this idea, then check again."
        elif copied_from_lesson(pack, own, min_tokens=COPY_MIN_WORDS) or _copies_hint(
            pack, concept, own
        ):
            feedback = "That matches the hint word for word. Try saying it in your own words."
        else:
            # "I do not know what glycolysis means" names a term and states nothing.
            unsure = unsure_sentences(tokens)
            said = [t for t in tokens if t.sentence not in unsure]
            graded = grade(pack, answer.answer_text, said, "marrow").concepts
            found = next(g for g in graded if g.concept.id == concept.id)
            strict = next(
                g
                for g in grade(pack, answer.answer_text, said, "rigid").concepts
                if g.concept.id == concept.id
            )
            single = {h.start for g in graded for h in g.hits if " " not in h.surface.strip()}
            conflict = found.denied or concept.id in (
                reversed_ideas(graded, said) | misstated(pack, answer.answer_text, said, graded)
            )
            answered = answers_relation(pack.id, concept.id, graded, said, answer.answer_text)
            if answered is None:
                answered = answers_question(concept, found, said)
            if conflict:
                feedback = reversed_feedback(concept.plain_definition)
            elif unsure and not found.hits and not answered:
                feedback = UNSURE_FEEDBACK
            elif not answered and all(
                t.start in single or t.norm in ARTICLES or t.norm in FILLER for t in said
            ):
                feedback = LISTED_FEEDBACK
            elif answered is False:
                # The question asks what happens; a key term alone does not say it.
                feedback = (
                    NAMED_FEEDBACK.format(prompt=concept.micro_check.prompt)
                    if found.hits
                    else _feedback(concept, before, False, [])
                )
            elif answered:
                unexplained.discard(concept.id)
                covered[concept.id] = [kt.term for kt in concept.key_terms]
                rescued = collect_rescues(
                    [(hit, found) for hit in found.hits],
                    {(concept.id, t) for t in strict.covered},
                )
                feedback = _feedback(concept, "mastered", True, rescued)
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
                if shown - set(asked) and _about_the_question(pack, concept, asked, said, graded):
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
                feedback = _feedback(
                    concept,
                    _status(concept, covered[concept.id], concept.id in unexplained),
                    bool(found.covered),
                    rescued,
                )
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
