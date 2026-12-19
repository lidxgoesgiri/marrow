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


def practiced(pack: StudyPack, practice: dict) -> list[list]:
    """Status, score and feedback for each fill-in answer, after a first recall of the notes."""
    report = audit_recall(pack, practice["recall"], "keyboard", 50)
    sealed = SealedAudit(pack=pack, lesson_source="learner_notes", report=report)
    found = []
    for index, text in practice["answers"]:
        answer = RepairAnswer(concept_id=pack.concepts[index].id, answer_text=text)
        repaired, outcomes = apply_repairs(sealed, [answer])
        found.append(
            [outcomes[0].status_after, repaired.repair.updated_score, outcomes[0].feedback]
        )
    return found


def outcome(case: dict) -> dict:
    """What frontend/src/lib/engine/extract-parity.test.ts compares, from the same file."""
    raw = case["raw_text"]
    raw = raw if isinstance(raw, str) else "".join(text * times for text, times in raw)
    try:
        pack, warnings = extract_study_pack(case["title"], raw, case.get("subject"))
    except AppError as error:
        return {"error": error.detail}
    found = {
        "id": pack.id,
        "subject": pack.subject,
        "concepts": [
            [c.id, [kt.term for kt in c.key_terms], c.micro_check.prompt, c.micro_check.plain_hint]
            for c in pack.concepts
        ],
        "links": [link.id for link in pack.causal_links],
        "warnings": warnings,
    }
    if "practice" in case:
        found["practice"] = practiced(pack, case["practice"])
    return found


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
    notes = (
        "Green plants make food in a way called photosynthesis. Their green pigment is called "
        "chlorophyll. Water leaves through tiny pores called stomata."
    )
    pack, _ = extract_study_pack("Plants", notes)
    assert {"photosynthesis", "chlorophyll", "stomata"} <= key_terms(pack)


WATER_CYCLE = (
    "The water cycle is the process that moves water around the Earth. The sun heats water in "
    "oceans and lakes, and it evaporates to form water vapour. Water vapour rises, cools and "
    "condenses to form clouds. Water falls back to the land as precipitation, such as rain, snow "
    "or hail. Some water runs off the land into rivers, and some soaks into the ground to become "
    "groundwater. Plants release water vapour from their leaves in a process called transpiration."
)


@pytest.mark.parametrize(
    ("notes", "generic"),
    [
        (WATER_CYCLE, {"process", "form", "land"}),
        (INDONESIAN, {"proses", "hasil"}),
        ("Fotosintesis menghasilkan glukosa. " + INDONESIAN, {"proses", "hasil"}),
    ],
)
def test_words_for_any_lesson_are_never_key_terms(notes, generic):
    pack, _ = extract_study_pack("Notes", notes)
    assert not key_terms(pack) & generic


def test_a_verb_after_that_is_not_a_key_term():
    notes = (
        "Photosynthesis is the process plants use to make food. It happens in the leaves, mostly "
        "in cells that contain chlorophyll. Chlorophyll absorbs light energy from the sun. The "
        "plant takes in carbon dioxide through small holes called stomata. Water is taken up "
        "from the soil by the roots."
    )
    pack, _ = extract_study_pack("Notes", notes)
    assert "contain" not in key_terms(pack)
    assert {"leaves", "cells"} <= key_terms(pack)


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


def cloze_idea(pack: StudyPack, words: str = "by-product"):
    return next(c for c in pack.concepts if words in c.micro_check.prompt)


def test_a_fill_in_question_gets_a_hint_that_does_not_give_the_answer_away():
    idea = cloze_idea(extract_study_pack("Photosynthesis", CLOZE_NOTES)[0])
    # "product" of "by-product" names nothing of its own, so it stays in the sentence.
    assert idea.micro_check.prompt.endswith("“[blank] is released into the air as a by-product.”")
    assert idea.micro_check.plain_hint == "The missing word starts with “o”."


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
    assert "oxygen" not in wrong.feedback.lower()


def practice_on(notes: str, recall: str, words: str, answers: list[str]) -> list[str]:
    pack, _ = extract_study_pack("Notes", notes)
    report = audit_recall(pack, recall, "keyboard", 50)
    sealed = SealedAudit(pack=pack, lesson_source="learner_notes", report=report)
    idea = cloze_idea(pack, words)
    return [
        apply_repairs(sealed, [RepairAnswer(concept_id=idea.id, answer_text=text)])[1][
            0
        ].status_after
        for text in answers
    ]


@pytest.mark.parametrize(
    ("answer", "status"),
    [
        ("oxygen", "mastered"),
        ("Oxygen is released as a waste gas.", "mastered"),
        ("oxygn", "mastered"),
        ("Oksigen dilepaskan ke udara.", "mastered"),
        ("Glucose is released as a by-product.", "blind_spot"),
        ("Glucose is released into the air as a by-product.", "blind_spot"),
        ("Oxygen is not released into the air.", "blind_spot"),
        ("No oxygen is released into the air.", "blind_spot"),
    ],
)
def test_a_fill_in_answer_needs_its_own_word_in_the_blank(answer, status):
    assert practice_on(CLOZE_NOTES, "I like plants.", "by-product", [answer]) == [status]


PLANT_NOTES = (
    "Photosynthesis happens in the chloroplasts of plant cells. Chlorophyll, a green pigment, "
    "absorbs light energy from the sun. The plant takes in carbon dioxide through small pores "
    "called stomata and water through its roots. Using the light energy, the plant turns carbon "
    "dioxide and water into glucose, a sugar it uses for food. Oxygen is released into the air "
    "as a by-product. The glucose can be stored as starch for later."
)


@pytest.mark.parametrize(
    ("words", "answer", "status"),
    [
        # Judge V19: "glucose and water" closed "...and [water] into [glucose]".
        ("turns carbon dioxide", "glucose and water", "blind_spot"),
        ("turns carbon dioxide", "water and glucose", "mastered"),
        (
            "turns carbon dioxide",
            "The plant turns carbon dioxide and water into glucose.",
            "mastered",
        ),
        ("happens in the", "chloroplasts photosynthesis", "blind_spot"),
        ("happens in the", "photosynthesis, chloroplasts", "mastered"),
        ("pigment, absorbs", "green, chlorophyll", "blind_spot"),
        ("pigment, absorbs", "chlorophyll and green", "mastered"),
    ],
)
def test_a_list_of_the_missing_words_fills_the_blanks_in_order(words, answer, status):
    assert practice_on(PLANT_NOTES, "I like plants.", words, [answer]) == [status]


def test_each_blank_needs_its_own_term_even_after_a_first_recall_that_named_one():
    # The first recall names chlorophyll; the practice answer alone must still fill both blanks.
    statuses = practice_on(
        NOTES,
        "Chlorophyll is green.",
        "captures the sunlight",
        [
            "Chlorophyll in the roots captures the sunlight.",
            "Leaves in the chlorophyll captures the sunlight.",
            "chlorophyll, leaves",
            "Chlorophyll in the leavs captures the sunlight.",
        ],
    )
    assert statuses == ["partial", "partial", "mastered", "mastered"]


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


@pytest.mark.parametrize(
    "case",
    json.loads(
        (Path(__file__).parents[2] / "evals/notes_relations.json").read_text(encoding="utf-8")
    ),
)
def test_reversing_the_same_words_in_notes_keeps_the_ideas_open(case):
    pack, _ = extract_study_pack(case["title"], case["raw"])
    correct = audit_recall(pack, case["correct"], "keyboard", 70)
    wrong = audit_recall(pack, case["reversed"], "keyboard", 70)
    assert correct.meaning_score == 100
    assert not any(c.conflict for c in correct.concept_results)
    assert all(c.conflict for c in wrong.concept_results)
    assert wrong.meaning_score == wrong.rigid_baseline.score == 0
    # Synonyms, passive sentences and equivalent comparisons stay right.
    for text in case.get("controls", []):
        assert not any(c.conflict for c in audit_recall(pack, text, "keyboard", 70).concept_results)


WATER_NOTES = (
    "The water cycle moves water between the land, the oceans and the air. The sun heats water in "
    "oceans and lakes, and the water evaporates into water vapour. As the vapour rises, it cools "
    "and condenses into tiny droplets that form clouds. When the droplets join and get heavy, they "
    "fall as precipitation, such as rain or snow. Rainwater runs off into rivers or soaks into the "
    "ground, where it becomes groundwater. Plants also release water vapour through their leaves in "
    "a process called transpiration."
)


def test_a_subject_inside_another_notes_subject_is_not_a_borrowed_predicate():
    # "The water runs off into rivers" restates "Rainwater runs off into rivers": same thing.
    pack, _ = extract_study_pack("The water cycle", WATER_NOTES)
    report = audit_recall(
        pack,
        "The sun heats ocean water so it evaporates into vapour. The vapour rises, cools and "
        "condenses into droplets that make clouds. Heavy droplets fall as precipitation like rain "
        "or snow. The water runs off into rivers or soaks into the ground as groundwater, and "
        "plants give off vapour through transpiration.",
        "keyboard",
        70,
    )
    assert not any(c.conflict for c in report.concept_results)
