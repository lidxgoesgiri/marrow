"""Immediate blind-spot micro-repair, graded with the same forgiving matcher."""

from datetime import date, timedelta

from app.audit.envelope import RepairState, SealedAudit
from app.audit.model import ConceptStatus
from app.audit.semantic_engine import (
    ARTICLES,
    COPY_RATIO,
    ConceptGrade,
    answers_question,
    grade,
    lesson_pieces,
    misstated,
    reversed_ideas,
    unsure_words,
    weighted_percent,
)
from app.audit.service import COPIED_FEEDBACK, collect_rescues, half_up, reversed_feedback
from app.normalize.bilingual import translate
from app.normalize.compare import classify
from app.normalize.tokenizer import Token, content_tokens, sentence_spans, tokenize
from app.platform.apperr import AppError
from app.repair.model import RepairAnswer, RepairOutcome, SpacedReviewItem
from app.repair.relations import (
    BUT,
    NO,
    Verdict,
    names_answer,
    relation_verdict,
    short_answer,
    short_sentence,
)
from app.study.model import ConceptNode, StudyPack
from app.study.service import BLANK, fill_in_blanks

REVIEW_DAYS = (3, 7)
# Fewer words than this, beyond the ones the question shows, cannot be told from the learner's
# own words: "If the resistance goes up, the current goes down" repeats the question and adds
# one word. The same holds for a hint sentence copied whole: "The current goes down." is how
# anyone would answer, while a pasted hint of eight new words is not.
COPY_MIN_WORDS = 8
# How many words an answer may use to fill one blank of a fill-in question: "the leaves".
FILL_WORDS = 3
HINT_COPY_FEEDBACK = "That matches the hint word for word. Try saying it in your own words."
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
# A whole sentence the rules could not read: asking for "a sentence" again would be wrong.
UNMATCHED_FEEDBACK = (
    "Marrow could not match this to the lesson check. Compare it with the hint, then try other "
    "words: {prompt}"
)
# From this many words an answer counts as a sentence, not a named term.
SENTENCE_WORDS = 4


def _copied(
    pack: StudyPack, concept: ConceptNode, tokens: list[Token], shown: set[str]
) -> str | None:
    """Where a pasted answer comes from, "hint" or "lesson"; None for the learner's own words.

    A paste says COPY_MIN_WORDS words or more beyond the question, nearly all of them inside
    whole sentences of the hint or the lesson. "It is split into two smaller molecules called
    pyruvate" repeats lesson words but holds no whole sentence. A key-idea label does not count:
    the app shows the labels to be remembered.
    """
    norms = [t.norm for t in tokens]
    own = [i for i, norm in enumerate(norms) if norm not in shown]
    if len(own) < COPY_MIN_WORDS:
        return None
    labels = {" ".join(t.norm for t in tokenize(c.label)) for c in pack.concepts}
    inside: set[int] = set()
    source = "lesson"
    for piece in lesson_pieces(pack):
        for start, end in sentence_spans(piece):
            line = [t.norm for t in tokenize(piece[start:end])]
            if not line or " ".join(line) in labels:
                continue
            for i in range(len(norms) - len(line) + 1):
                if norms[i : i + len(line)] == line:
                    inside.update(range(i, i + len(line)))
                    if piece == concept.micro_check.plain_hint:
                        source = "hint"
    return source if sum(i in inside for i in own) >= COPY_RATIO * len(own) else None


def _fillers(before: str | None, after: str | None, said: list[Token]) -> list[list[Token]]:
    """What an answer that repeats the words around a blank puts in that blank."""
    sentences: dict[int, list[Token]] = {}
    for token in said:
        sentences.setdefault(token.sentence, []).append(token)
    found = []
    for words in sentences.values():
        for i, token in enumerate(words):
            if before is None:
                if token.norm == after:
                    found.append(words[max(0, i - FILL_WORDS) : i])
            elif token.norm == before:
                rest = words[i + 1 : i + 2 + FILL_WORDS]
                ends = [j for j, t in enumerate(rest) if t.norm == after]
                if ends:
                    found.append(rest[: ends[0]])
                elif after is None:
                    found.append(rest[:FILL_WORDS])
    return [filler for filler in found if filler]


def _fills_blanks(
    concept: ConceptNode, found: ConceptGrade, graded: tuple[ConceptGrade, ...], said: list[Token]
) -> Verdict:
    """A fill-in answer earns the idea when it holds every blank's own key term, however
    spelled, and no blank it writes out holds a term that belongs elsewhere: "Clouds condense
    to form water vapour" swaps two. "against": it denies the notes ("Oxygen is not released")."""
    if not any(t.norm in NO for t in tokenize(concept.plain_definition)):
        at = {t.start: i for i, t in enumerate(said)}
        for hit in found.hits:
            i = at[hit.start]
            for j, token in enumerate(said):
                lo, hi = sorted((i, j))
                if (
                    token.norm in NO
                    and token.clause == said[i].clause
                    and not any(t.norm in BUT for t in said[lo:hi])
                ):
                    return "against"
    # Every key term, of this idea or another, read at each word of the answer.
    terms: dict[int, set[tuple[str, str]]] = {}
    for g in graded:
        for hit in g.hits:
            for token in said:
                if hit.start <= token.start < hit.end:
                    terms.setdefault(token.start, set()).add((g.concept.id, hit.key_term))
    blanks = fill_in_blanks(concept)
    for before, after, own in blanks:
        held = [
            set().union(*(terms.get(t.start, set()) for t in filler))
            for filler in _fillers(before, after, said)
        ]
        held = [h for h in held if h]
        if held and not any((concept.id, term) in h for h in held for term in own):
            return "absent"
    # Key terms and nothing else fill the blanks in order: "glucose and water" swaps
    # "...and [water] into [glucose]".
    if all(t.stop or t.start in terms for t in said):
        firsts = [
            min((h.start for h in found.hits if h.key_term in own), default=-1)
            for own in dict.fromkeys(tuple(own) for _, _, own in blanks)
        ]
        named = [first for first in firsts if first >= 0]
        if named != sorted(named):
            return "absent"
    return "said" if len(found.covered) == len(concept.key_terms) else "absent"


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
        # One word can fill a blank: "transpiration".
        fill_in = BLANK in concept.micro_check.prompt
        # An answer may repeat its question ("If the resistance goes up, ..."), and a fill-in
        # answer the words around its blanks: only what the answer adds can be a copy.
        shown = {t.norm for t in tokenize(concept.micro_check.prompt)}
        rescued = []
        # A formula counts each letter: "I = V / R".
        words = tokens if "=" in answer.answer_text else [w for w in tokens if len(w.norm) >= 2]
        # One word fills a blank or answers "Which branch makes the laws?" or "Where…?".
        if len(words) < (1 if fill_in or short_answer(pack.id, concept.id) else 2):
            feedback = "Write a few words about this idea, then check again."
        elif copied := _copied(pack, concept, tokens, shown):
            feedback = HINT_COPY_FEEDBACK if copied == "hint" else COPIED_FEEDBACK
        else:
            text = answer.answer_text
            # One word stands for the sentence the question asks for: "interpret" is "The
            # courts interpret the laws.", so the rule can tell "interpret" from "make".
            if len([t for t in tokens if t.norm not in ARTICLES]) == 1 and not unsure_words(
                tokens, text
            ):
                sentence = short_sentence(pack.id, concept.id, text.strip().rstrip(".!"))
                if sentence:
                    text, tokens = sentence, tokenize(sentence)
            # "I do not know what glycolysis means" names a term and states nothing.
            unsure = unsure_words(tokens, text)
            said = [t for t in tokens if t.start not in unsure]
            graded = grade(pack, text, said, "marrow").concepts
            found = next(g for g in graded if g.concept.id == concept.id)
            strict = next(
                g for g in grade(pack, text, said, "rigid").concepts if g.concept.id == concept.id
            )
            single = {h.start for g in graded for h in g.hits if " " not in h.surface.strip()}
            verdict = relation_verdict(pack.id, concept.id, graded, said, text)
            if verdict is None and fill_in:
                verdict = _fills_blanks(concept, found, graded, said)
            # A rule reads a denial with the phrase it denies, closer than the grader's own
            # check of the denial's clause.
            ruled = verdict is not None or names_answer(pack.id, concept.id)
            answered = (
                answers_question(concept, found, said) if verdict is None else verdict == "said"
            )
            conflict = (
                (found.denied and not ruled)
                or verdict == "against"
                or concept.id
                in (reversed_ideas(graded, said) | misstated(pack, text, said, graded))
            )
            if conflict:
                if len({t.sentence for t in said}) > 1:
                    feedback = (
                        "Check the claims together. One part conflicts with the lesson. "
                        "Try one consistent explanation. " + concept.plain_definition
                    )
                else:
                    feedback = reversed_feedback(concept.plain_definition)
            elif unsure and not found.hits and not answered:
                feedback = UNSURE_FEEDBACK
            elif (
                not (fill_in or names_answer(pack.id, concept.id))
                and not answered
                and all(t.start in single or t.norm in ARTICLES or t.norm in FILLER for t in said)
            ):
                feedback = LISTED_FEEDBACK
            elif answered is False:
                # The question asks what happens; a key term alone does not say it. A fill-in
                # question gets the first-letter hint again.
                named = UNMATCHED_FEEDBACK if len(words) >= SENTENCE_WORDS else NAMED_FEEDBACK
                # Key terms the one-word sentence supplied were not named by the learner.
                own = bool(found.hits) and text == answer.answer_text
                feedback = (
                    named.format(prompt=concept.micro_check.prompt)
                    if own and not fill_in
                    else _feedback(concept, before, own, [])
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
