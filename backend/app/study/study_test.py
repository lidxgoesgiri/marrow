import pytest
from pydantic import ValidationError

from app.audit.service import audit_recall
from app.platform.apperr import AppError
from app.study.ingest import pdf_text
from app.study.model import StudyPack
from app.study.service import extract_study_pack
from app.testkit.fixtures import make_text_pdf

NOTES = (
    "Photosynthesis is how plants make their own food. Plants take in sunlight, water, and "
    "carbon dioxide. Chlorophyll in the leaves captures the sunlight. The plant turns the water "
    "and carbon dioxide into glucose, which stores energy. Oxygen is released as a waste product, "
    "so plants give us the oxygen we breathe."
)


def test_notes_become_a_pack_whose_key_terms_come_from_the_notes():
    pack, _ = extract_study_pack("Photosynthesis", NOTES)
    assert 3 <= len(pack.concepts) <= 5
    assert pack.is_synthetic is False
    for concept in pack.concepts:
        for key_term in concept.key_terms:
            assert key_term.term.lower() in NOTES.lower()


def test_extraction_is_deterministic():
    first, _ = extract_study_pack("Photosynthesis", NOTES)
    second, _ = extract_study_pack("Photosynthesis", NOTES)
    assert first == second


def test_extracted_pack_can_grade_a_recall():
    pack, _ = extract_study_pack("Photosynthesis", NOTES)
    report = audit_recall(
        pack,
        "plants use sunlite and water and carbon dioxide to make glucose and oxygen",
        channel="keyboard",
        jol_confidence=50,
    )
    assert report.meaning_score > 0


def test_too_little_text_is_rejected_with_a_fix():
    with pytest.raises(AppError) as error:
        extract_study_pack("Tiny", "Plants grow.")
    assert error.value.status == 422
    assert "paste" in error.value.detail.lower()


def test_text_pdf_is_read():
    assert "Chlorophyll captures sunlight" in pdf_text(
        make_text_pdf(["Plants make food.", "Chlorophyll captures sunlight."])
    )


def test_pdf_without_text_is_treated_as_scanned():
    with pytest.raises(AppError) as error:
        pdf_text(make_text_pdf([]))
    assert "scanned" in error.value.detail


def test_pack_with_too_many_answer_forms_is_rejected():
    concept = {
        "label": "Idea",
        "plain_definition": "An idea.",
        "weight": 1,
        "key_terms": [
            {"term": f"term{n}", "aliases": ["alpha", "beta", "gamma"]} for n in range(6)
        ],
        "micro_check": {"prompt": "Why?", "plain_hint": "Because."},
    }
    pack = {
        "id": "notes-big",
        "title": "Big",
        "subject": "Test",
        "reading_level": "Any",
        "source_text": "Text.",
        "concepts": [{**concept, "id": f"idea-{n}"} for n in range(8)],
    }
    with pytest.raises(ValidationError):
        StudyPack.model_validate(pack)
