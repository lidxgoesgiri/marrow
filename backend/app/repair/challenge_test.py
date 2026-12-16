"""Answers picked to break the grader: wrong ideas that must stay open, right ones that must pass.

The offline TypeScript engine runs the same file, so both give the same verdicts.
"""

import json
from datetime import date
from pathlib import Path

import pytest

from app.audit.envelope import SealedAudit
from app.audit.service import audit_recall
from app.demo.catalog import find_pack
from app.repair.model import RepairAnswer
from app.repair.service import apply_repairs, spaced_reviews
from app.testkit.fixtures import sealed_for

CASES = json.loads(
    (Path(__file__).parents[2] / "evals" / "challenge_cases.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", CASES["repairs"], ids=lambda case: case["id"])
def test_practice_answer(case):
    sealed, outcomes = apply_repairs(
        sealed_for(case["persona"]),
        [RepairAnswer(concept_id=case["concept"], answer_text=case["answer"])],
    )
    assert sealed.repair.updated_score == case["score_after"]
    assert outcomes[0].status_after == case["status_after"]


@pytest.mark.parametrize("case", CASES["recalls"], ids=lambda case: case["id"])
def test_first_recall(case):
    pack = find_pack(case["pack"])
    report = audit_recall(pack, case["recall"], "keyboard", 75)
    items = report.concept_results
    assert report.meaning_score == case["meaning"]
    assert [i.concept_id for i in items if i.status == "mastered"] == case["key_terms_found"]
    assert [i.concept_id for i in items if i.conflict] == case["conflicts"]
    sealed = SealedAudit(pack=pack, lesson_source="bundled", report=report)
    assert len(spaced_reviews(sealed, date(2026, 12, 16))) == case["reviews"]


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
