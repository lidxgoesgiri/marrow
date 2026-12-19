"""Answers picked to break the grader: wrong ideas that must stay open, right ones that must pass.

The offline TypeScript engine runs the same file, so both give the same verdicts.
"""

import json
import os
from datetime import date
from pathlib import Path

import pytest

from app.audit.envelope import SealedAudit
from app.audit.service import audit_recall
from app.demo.catalog import find_pack
from app.repair.model import RepairAnswer
from app.repair.service import apply_repairs, spaced_reviews
from app.testkit.fixtures import sealed_for

EVALS = Path(__file__).parents[2] / "evals"
CASES = json.loads((EVALS / "challenge_cases.json").read_text(encoding="utf-8"))
OUTCOMES = EVALS / "challenge_outcomes.json"


def _check(case, sealed, outcome):
    assert sealed.repair.updated_score == case["score_after"]
    assert outcome.status_after == case["status_after"]
    # One decision: the words say "Your answer matches" exactly when the idea is closed.
    assert outcome.feedback.startswith("Your answer matches") == (
        outcome.status_after == "mastered"
    )
    assert (case["concept"] in sealed.repair.repaired_ids) == (outcome.status_after == "mastered")


@pytest.mark.parametrize("case", CASES["repairs"], ids=lambda case: case["id"])
def test_practice_answer(case):
    sealed, outcomes = apply_repairs(
        sealed_for(case["persona"]),
        [RepairAnswer(concept_id=case["concept"], answer_text=case["answer"])],
    )
    _check(case, sealed, outcomes[0])


@pytest.mark.parametrize("case", CASES["listed"], ids=lambda case: case["id"])
def test_practice_after_a_list_of_key_words(case):
    pack = find_pack(case["pack"])
    report = audit_recall(pack, case["recall"], "keyboard", 75)
    sealed, outcomes = apply_repairs(
        SealedAudit(pack=pack, lesson_source="bundled", report=report),
        [RepairAnswer(concept_id=case["concept"], answer_text=case["answer"])],
    )
    _check(case, sealed, outcomes[0])
    assert outcomes[0].repaired == (case["status_after"] == "mastered")


@pytest.mark.parametrize("case", CASES["sequences"], ids=lambda case: case["id"])
def test_attempts_do_not_add_up_to_a_right_answer(case):
    sealed = sealed_for(case["persona"])
    for text in case["answers"]:
        sealed, outcomes = apply_repairs(
            sealed, [RepairAnswer(concept_id=case["concept"], answer_text=text)]
        )
    _check(case, sealed, outcomes[0])


@pytest.mark.parametrize("case", CASES["recalls"], ids=lambda case: case["id"])
def test_first_recall(case):
    pack = find_pack(case["pack"])
    report = audit_recall(pack, case["recall"], "keyboard", 75)
    items = report.concept_results
    assert report.meaning_score == case["meaning"]
    if "flags" in case:
        assert report.anti_gaming_flags == case["flags"]
    assert [i.concept_id for i in items if i.status == "mastered"] == case["key_terms_found"]
    assert [i.concept_id for i in items if i.conflict] == case["conflicts"]
    sealed = SealedAudit(pack=pack, lesson_source="bundled", report=report)
    assert len(spaced_reviews(sealed, date(2026, 12, 16))) == case["reviews"]


def _start(case):
    if "persona" in case:
        return sealed_for(case["persona"])
    pack = find_pack(case["pack"])
    report = audit_recall(pack, case["recall"], "keyboard", 75)
    return SealedAudit(pack=pack, lesson_source="bundled", report=report)


def test_every_practice_verdict_matches_the_file_the_offline_engine_is_tested_against():
    """Scores, statuses, terms and feedback words, so the TypeScript mirror can match them all.

    After a rule change, read the diff, then: MARROW_WRITE_OUTCOMES=1 uv run pytest
    """
    seen = {}
    for case in CASES["repairs"] + CASES["listed"] + CASES["sequences"]:
        sealed = _start(case)
        for text in case.get("answers", [case.get("answer")]):
            sealed, outcomes = apply_repairs(
                sealed, [RepairAnswer(concept_id=case["concept"], answer_text=text)]
            )
        seen[case["id"]] = {
            "repair": sealed.repair.model_dump(mode="json"),
            "outcome": outcomes[0].model_dump(mode="json"),
        }
    text = json.dumps(seen, indent=1, ensure_ascii=False) + "\n"
    if os.environ.get("MARROW_WRITE_OUTCOMES"):
        OUTCOMES.write_text(text, encoding="utf-8", newline="\n")
    assert OUTCOMES.read_text(encoding="utf-8") == text


def test_listed_key_words_stay_open_until_explained():
    pack = find_pack("biology-respiration")
    report = audit_recall(
        pack,
        "glucose oxygen mitochondria powerhouse energy ATP carbon dioxide water glycolysis "
        "cytoplasm split",
        "keyboard",
        75,
    )
    assert report.meaning_score == 50
    assert all(item.status == "partial" for item in report.concept_results)
    sealed = SealedAudit(pack=pack, lesson_source="bundled", report=report)
    answer = RepairAnswer(
        concept_id="mitochondria", answer_text="The mitochondria release most of the energy."
    )
    sealed, outcomes = apply_repairs(sealed, [answer])
    assert outcomes[0].status_before == "partial" and outcomes[0].repaired
    assert sealed.repair.explained == ["mitochondria"]
    assert sealed.repair.repaired_ids == ["mitochondria"]
    # The first score stays capped: the list itself earned no more.
    assert sealed.repair.updated_score == 50
    _, again = apply_repairs(sealed, [answer])
    assert again[0].status_before == "mastered"
