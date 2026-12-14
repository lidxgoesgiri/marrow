import time
import zlib
from io import BytesIO

import pytest
from pydantic import ValidationError
from pypdf import PdfReader, PdfWriter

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


def test_very_long_words_never_become_key_terms():
    long = "z" * 61
    notes = (
        f"The {long} is the main idea of this lesson. Every {long} needs water and light. "
        f"A {long} grows in soil near rivers. Farmers protect each {long} from insects."
    )
    pack, _ = extract_study_pack("Long words", notes)
    assert all(len(kt.term) <= 60 for c in pack.concepts for kt in c.key_terms)


def test_everyday_words_never_become_key_terms():
    notes = (
        "The cell is the basic unit of life. This means every organism is made of cells. "
        "Cells always need energy to survive. Mitochondria sometimes divide inside the cell."
    )
    pack, _ = extract_study_pack("Cells", notes)
    terms = {kt.term for c in pack.concepts for kt in c.key_terms}
    assert not terms & {"means", "always", "sometimes"}


def owner_locked_pdf(algorithm: str | None) -> bytes:
    reader = PdfReader(
        BytesIO(make_text_pdf(["Plants make food.", "Chlorophyll captures sunlight."]))
    )
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt(user_password="", owner_password="owner-only", algorithm=algorithm)
    out = BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.mark.parametrize("algorithm", [None, "AES-256"])
def test_pdf_locked_only_against_editing_is_still_read(algorithm):
    assert "Chlorophyll captures sunlight" in pdf_text(owner_locked_pdf(algorithm))


def heavy_shared_stream_pdf(pages: int = 30, repeats: int = 400_000) -> bytes:
    """Tiny file, but every page points at one huge compressed stream of text operators."""
    content = zlib.compress(b"BT /F1 12 Tf 72 720 Td " + b"(word) Tj " * repeats + b"ET")
    kids = " ".join(f"{3 + n} 0 R" for n in range(pages))
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {pages} >>".encode(),
        *[
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {3 + pages} 0 R "
            f"/Resources << /Font << /F1 {4 + pages} 0 R >> >> >>".encode()
            for _ in range(pages)
        ],
        f"<< /Length {len(content)} /Filter /FlateDecode >>\nstream\n".encode()
        + content
        + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    pdf = b"%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    pdf += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    pdf += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return pdf


def test_pdf_with_huge_page_content_is_refused_quickly():
    started = time.perf_counter()
    with pytest.raises(AppError):
        pdf_text(heavy_shared_stream_pdf())
    assert time.perf_counter() - started < 2
