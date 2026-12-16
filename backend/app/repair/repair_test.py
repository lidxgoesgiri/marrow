from datetime import date

import pytest

from app.audit.envelope import SealedAudit
from app.audit.service import audit_recall
from app.demo.catalog import find_pack
from app.platform.apperr import AppError
from app.repair.model import RepairAnswer
from app.repair.service import apply_repairs, spaced_reviews
from app.testkit.fixtures import sealed_for

TODAY = date(2026, 12, 14)


def answer(concept_id: str, text: str) -> RepairAnswer:
    return RepairAnswer(concept_id=concept_id, answer_text=text)


def test_correct_repair_with_typos_lifts_maya_to_full_mastery():
    sealed, outcomes = apply_repairs(
        sealed_for("maya"),
        [answer("glycolysis", "glucose gets split in the sitoplasm first. that is glycolisis")],
    )
    assert (sealed.report.meaning_score, sealed.repair.updated_score, sealed.repair.score_gain) == (
        85,
        100,
        15,
    )
    assert outcomes[0].repaired is True
    assert (outcomes[0].status_before, outcomes[0].status_after) == ("blind_spot", "mastered")
    assert {t.learner_token for t in outcomes[0].rescued_tokens} == {"sitoplasm", "glycolisis"}


def test_wrong_answer_keeps_the_score_and_shows_the_hint():
    sealed, outcomes = apply_repairs(
        sealed_for("maya"), [answer("glycolysis", "it makes a lot of energy")]
    )
    assert sealed.repair.updated_score == 85
    assert outcomes[0].repaired is False
    assert "pyruvate" in outcomes[0].feedback


def test_partial_progress_carries_over_to_the_next_round():
    pack = find_pack("biology-respiration")
    report = audit_recall(
        pack,
        "The mitochondria are the powerhouse and release energy stored as ATP so the cell "
        "can move. Carbon dioxide and water are waste.",
        "keyboard",
        75,
    )
    start = SealedAudit(pack=pack, lesson_source="bundled", report=report)
    assert report.meaning_score == 62  # 8 of 13 weight points
    first, outcomes = apply_repairs(start, [answer("inputs", "it takes in glucose from food")])
    assert outcomes[0].status_after == "partial"
    assert first.repair.updated_score == 73  # half of a weight-3 concept more
    second, outcomes = apply_repairs(first, [answer("inputs", "and oxygen from the air")])
    assert outcomes[0].status_after == "mastered"
    assert second.repair.updated_score == 85  # same as a fresh audit with these terms
    assert second.repair.repaired_ids == ["inputs"]


def test_a_question_about_what_happens_is_not_closed_piece_by_piece():
    first, outcomes = apply_repairs(sealed_for("sam"), [answer("judicial", "the courts decide")])
    assert (outcomes[0].status_after, first.repair.updated_score) == ("blind_spot", 64)
    assert outcomes[0].feedback.startswith("You named a key term.")
    second, outcomes = apply_repairs(first, [answer("judicial", "they interpret the constitution")])
    assert (outcomes[0].status_after, second.repair.updated_score) == ("mastered", 79)


def test_one_word_answer_is_not_counted():
    sealed, outcomes = apply_repairs(sealed_for("maya"), [answer("glycolysis", "cytoplasm")])
    assert outcomes[0].repaired is False
    assert sealed.repair.updated_score == 85
    assert "few words" in outcomes[0].feedback


def test_copying_the_hint_is_not_counted():
    hint = find_pack("biology-respiration").concept("glycolysis").micro_check.plain_hint
    sealed, outcomes = apply_repairs(sealed_for("maya"), [answer("glycolysis", hint)])
    assert outcomes[0].repaired is False
    assert sealed.repair.updated_score == 85


def test_unknown_concept_is_rejected():
    with pytest.raises(AppError) as error:
        apply_repairs(sealed_for("maya"), [answer("photosynthesis", "plants make food from light")])
    assert error.value.status == 422


def test_spaced_reviews_revisit_every_idea_that_was_not_mastered():
    reviews = spaced_reviews(sealed_for("sam"), TODAY)
    assert [(r.concept_id, r.interval_days, r.due_date) for r in reviews] == [
        ("judicial", 3, "2026-12-17"),
        ("purpose", 3, "2026-12-17"),
        ("judicial", 7, "2026-12-21"),
        ("purpose", 7, "2026-12-21"),
    ]


def test_hint_with_a_word_in_front_is_still_a_copy():
    hint = find_pack("biology-respiration").concept("glycolysis").micro_check.plain_hint
    sealed, outcomes = apply_repairs(sealed_for("maya"), [answer("glycolysis", "ok " + hint)])
    assert outcomes[0].repaired is False
    assert sealed.repair.updated_score == 85


def test_backwards_repair_answer_is_not_counted():
    pack = find_pack("physics-ohms-law")
    report = audit_recall(pack, "Voltage is the push that drives things.", "keyboard", 50)
    sealed, outcomes = apply_repairs(
        SealedAudit(pack=pack, lesson_source="bundled", report=report),
        [answer("inverse", "more resistance means the current goes up, more current")],
    )
    assert outcomes[0].status_after == "blind_spot"
    assert outcomes[0].feedback.startswith("Check this idea")
