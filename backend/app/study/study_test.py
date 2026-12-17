import json
import textwrap
import time
import tracemalloc
import zlib
from io import BytesIO
from pathlib import Path

import pytest
from pydantic import ValidationError
from pypdf import PdfReader, PdfWriter

from app.audit.envelope import SealedAudit
from app.audit.semantic_engine import grade
from app.audit.service import audit_recall
from app.demo.catalog import find_pack
from app.normalize.tokenizer import tokenize
from app.platform.apperr import AppError
from app.repair.model import RepairAnswer
from app.repair.service import apply_repairs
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
BULLETS = (
    "- V = I * R\n"
    "- Higher R -> lower I when voltage stays the same\n"
    "- Resistance slows the current in a wire\n"
    "- Voltage pushes the current around the circuit"
)
INDONESIAN = (
    "Fotosintesis adalah proses tumbuhan membuat makanan sendiri. Tumbuhan menyerap cahaya "
    "matahari, air, dan karbondioksida. Klorofil di daun menangkap cahaya matahari. Tumbuhan "
    "mengubah air dan karbondioksida menjadi glukosa yang menyimpan energi. Oksigen dilepaskan "
    "sebagai sisa, sehingga tumbuhan menghasilkan oksigen untuk kita."
)


CASES_FILE = Path(__file__).with_name("extract_cases.json")


def key_terms(pack: StudyPack) -> set[str]:
    return {kt.term for c in pack.concepts for kt in c.key_terms}


def outcome(case: dict) -> dict:
    """What frontend/src/lib/engine/extract-parity.test.ts compares, from the same file."""
    raw = case["raw_text"]
    raw = raw if isinstance(raw, str) else "".join(text * times for text, times in raw)
    try:
        pack, warnings = extract_study_pack(case["title"], raw, case.get("subject"))
    except AppError as error:
        return {"error": error.detail}
    return {
        "id": pack.id,
        "subject": pack.subject,
        "concepts": [
            [c.id, [kt.term for kt in c.key_terms], c.micro_check.prompt, c.micro_check.plain_hint]
            for c in pack.concepts
        ],
        "links": [link.id for link in pack.causal_links],
        "warnings": warnings,
    }


@pytest.mark.parametrize(
    "case", json.loads(CASES_FILE.read_text(encoding="utf-8")), ids=lambda case: case["name"]
)
def test_extraction_matches_the_cases_the_device_engine_checks(case):
    assert outcome(case) == case["expected"]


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


def test_bullet_notes_keep_one_idea_per_line():
    pack, _ = extract_study_pack("Ohm's law", BULLETS)
    assert len(pack.concepts) >= 2
    for concept in pack.concepts:
        assert concept.plain_definition in BULLETS.replace("- ", "").split("\n")


def test_a_paragraph_wrapped_at_page_width_still_reads_as_sentences():
    # Text copied from a PDF breaks every line, mid-sentence too.
    wrapped = textwrap.fill(NOTES, 72)
    assert wrapped.count("\n") == 4
    assert extract_study_pack("Photosynthesis", wrapped) == extract_study_pack(
        "Photosynthesis", NOTES
    )


def test_acronyms_and_formulas_can_be_key_terms():
    notes = (
        "ATP stores energy for cells. DNA carries genetic code. CO2 and H2O are waste from "
        "respiration. The pH of blood stays near seven."
    )
    pack, _ = extract_study_pack("Short terms", notes)
    assert {"atp", "dna", "co2", "ph"} <= key_terms(pack)


@pytest.mark.parametrize(
    ("pack_id", "verbs"),
    [
        ("biology-respiration", {"repair", "spends", "move", "grow"}),
        ("physics-ohms-law", {"drives"}),
        ("civics-checks-balances", {"interprets", "carries", "becoming"}),
    ],
)
def test_a_pasted_lesson_keeps_verbs_out_of_its_key_terms(pack_id, verbs):
    lesson = find_pack(pack_id)
    pack, _ = extract_study_pack(lesson.title, lesson.source_text)
    assert not key_terms(pack) & verbs


def test_terms_named_with_called_are_found():
    lesson = find_pack("biology-respiration")
    pack, _ = extract_study_pack(lesson.title, lesson.source_text)
    assert "glycolysis" in key_terms(pack)


def test_indonesian_notes_get_two_terms_per_idea_and_causal_links():
    pack, _ = extract_study_pack("Fotosintesis", INDONESIAN)
    assert max(len(c.key_terms) for c in pack.concepts) == 2
    assert pack.causal_links


@pytest.mark.parametrize("notes", [NOTES, BULLETS, INDONESIAN])
def test_practice_question_points_at_the_idea_without_naming_its_terms(notes):
    pack, _ = extract_study_pack("Notes", notes)
    for concept in pack.concepts:
        prompt = concept.micro_check.prompt
        asked = next(
            g.covered
            for g in grade(pack, prompt, tokenize(prompt), "marrow").concepts
            if g.concept.id == concept.id
        )
        assert not asked, prompt
        assert "[blank]" in prompt


CLOZE_NOTES = NOTES.replace(
    "Oxygen is released as a waste product, so plants give us the oxygen we breathe.",
    "Oxygen is released into the air as a by-product.",
)


def cloze_idea(pack: StudyPack):
    return next(c for c in pack.concepts if "by-[blank]" in c.micro_check.prompt)


def test_a_fill_in_question_gets_a_hint_that_does_not_give_the_answer_away():
    idea = cloze_idea(extract_study_pack("Photosynthesis", CLOZE_NOTES)[0])
    assert idea.micro_check.prompt.endswith("“[blank] is released into the air as a by-[blank].”")
    assert idea.micro_check.plain_hint == "The missing words start with “o” and “p”."


def test_a_fill_in_answer_may_repeat_the_words_around_the_blanks():
    pack, _ = extract_study_pack("Photosynthesis", CLOZE_NOTES)
    report = audit_recall(pack, "Plants make their own food from sunlight.", "keyboard", 50)
    sealed = SealedAudit(pack=pack, lesson_source="learner_notes", report=report)
    idea = cloze_idea(pack)

    def practice(text: str):
        return apply_repairs(sealed, [RepairAnswer(concept_id=idea.id, answer_text=text)])[1][0]

    assert practice("Oxygen is released into the air as a by-product.").status_after == "mastered"
    wrong = practice("Carbon dioxide is released into the air.")
    assert wrong.status_after != "mastered"
    assert "by-product" not in wrong.feedback


def test_notes_past_the_paste_limit_are_left_out_with_a_warning():
    pack, warnings = extract_study_pack(
        "Long", NOTES + " " * 20_000 + "Volcanoes pour out molten lava. " * 20
    )
    assert "Volcanoes" not in pack.source_text
    assert warnings == ["Only the first 8,000 characters were used."]


def test_a_huge_upload_is_cut_before_its_words_are_split():
    upload = "ab " * 1_400_000
    tracemalloc.start()
    try:
        with pytest.raises(AppError):
            extract_study_pack("Big", upload)
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert peak < 20_000_000


def test_empty_notes_are_called_too_short_and_two_sources_are_refused(client):
    url = "/api/v1/study-packs/extract"
    empty = client.post(url, data={"title": "Notes", "raw_text": ""})
    assert (empty.status_code, empty.json()["code"]) == (422, "not_enough_notes")
    both = client.post(
        url, data={"title": "Notes", "raw_text": NOTES}, files={"file": ("n.txt", NOTES.encode())}
    )
    assert (both.status_code, both.json()["code"]) == (422, "text_or_file")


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


if __name__ == "__main__":
    # After an intended change to the extractor: uv run python -m app.study.study_test
    cases = json.loads(CASES_FILE.read_text(encoding="utf-8"))
    for case in cases:
        case["expected"] = outcome(case)
    CASES_FILE.write_text(
        json.dumps(cases, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
