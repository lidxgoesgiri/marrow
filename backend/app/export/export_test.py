from datetime import UTC, date, datetime

import pytest

from app.export.html_proof import build_proof_html
from app.export.ics_builder import build_review_ics
from app.repair.model import RepairAnswer
from app.repair.service import apply_repairs
from app.testkit.fixtures import sealed_for

NOW = datetime(2026, 12, 14, 10, 30, tzinfo=UTC)


def test_html_proof_is_small_self_contained_and_escaped():
    html = build_proof_html(sealed_for("maya"), "<script>alert(1)</script>", NOW.date())
    assert len(html.encode("utf-8")) < 15_000
    assert "<script" not in html
    assert "&lt;script&gt;" in html
    assert "http://" not in html and "https://" not in html
    assert "Synthetic sample" in html
    assert "Difference from the strict check" in html
    for source, label in [
        ("sample", "Original sample"),
        ("edited", "Edited sample"),
        ("session", "Session input"),
    ]:
        proof = build_proof_html(sealed_for("maya"), None, NOW.date(), source)
        assert f"Recall source</th><td>{label}" in proof
    assert "85%" in html and "19%" in html


def test_html_proof_shows_mastery_after_repair():
    sealed, _ = apply_repairs(
        sealed_for("maya"),
        [
            RepairAnswer(
                concept_id="glycolysis", answer_text="glucose is split in the sitoplasm, glycolisis"
            )
        ],
    )
    html = build_proof_html(sealed, None, NOW.date())
    assert "85% to 100% (+15 points)" in html


def test_ics_has_two_all_day_reviews_in_rfc5545_form():
    ics = build_review_ics(sealed_for("sam"), date(2026, 12, 14), NOW)
    assert ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n")
    assert "\n" not in ics.replace("\r\n", "")
    assert all(len(line.encode("utf-8")) <= 75 for line in ics.split("\r\n"))
    assert "DTSTART;VALUE=DATE:20261217" in ics and "DTSTART;VALUE=DATE:20261221" in ics
    assert ics.count("BEGIN:VEVENT") == 2


def test_ics_escapes_text_values():
    ics = build_review_ics(sealed_for("sam"), date(2026, 12, 14), NOW)
    unfolded = ics.replace("\r\n ", "")
    assert "Checks and balances in a democracy" in unfolded
    assert "laws\\, " in unfolded or "\\n" in unfolded


def test_ics_strips_control_characters_from_lesson_text():
    sealed = sealed_for("sam")
    title = "Civics\rBEGIN:VALARM\r\nACTION:AUDIO"
    hostile = sealed.model_copy(update={"pack": sealed.pack.model_copy(update={"title": title})})
    ics = build_review_ics(hostile, date(2026, 12, 14), NOW)
    assert "\r" not in ics.replace("\r\n", "")
    assert not any(line.startswith(("BEGIN:VALARM", "ACTION:")) for line in ics.split("\r\n"))


def test_proof_names_a_backwards_idea_instead_of_calling_it_absent():
    from app.audit.envelope import SealedAudit
    from app.audit.service import audit_recall
    from app.demo.catalog import find_pack

    sealed = sealed_for("maya")
    pack = find_pack("physics-ohms-law")
    report = audit_recall(pack, "Less resistance means less current.", "keyboard", 50)
    html = build_proof_html(
        SealedAudit(pack=pack, lesson_source="bundled", report=report, repair=sealed.repair),
        None,
        date(2026, 12, 16),
    )
    assert "Stated against the lesson." in html and "16 December 2026" in html


def test_proof_prints_the_day_in_english_whatever_the_server_locale():
    import locale

    before = locale.setlocale(locale.LC_TIME)
    for name in ("de_DE.UTF-8", "de-DE", "German_Germany.1252"):
        try:
            locale.setlocale(locale.LC_TIME, name)
            break
        except locale.Error:
            continue
    else:
        pytest.skip("no German locale on this machine")
    try:
        html = build_proof_html(sealed_for("maya"), None, date(2026, 12, 16))
    finally:
        locale.setlocale(locale.LC_TIME, before)
    assert "16 December 2026" in html


def test_proof_blocks_scripts_and_names_linked_ideas_honestly():
    html = build_proof_html(sealed_for("maya"), None, NOW.date())
    csp = "default-src 'none'; style-src 'unsafe-inline'"
    assert f'<meta http-equiv="Content-Security-Policy" content="{csp}">' in html
    assert "Cause and effect explained" not in html
    assert "<h2>Cause and effect named in one sentence</h2>" in html
