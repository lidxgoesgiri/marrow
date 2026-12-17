"""Lesson text in a calendar file must not open new calendar lines."""

from datetime import UTC, date, datetime

import pytest

from app.export.ics_builder import build_review_ics
from app.testkit.fixtures import sealed_for

NOW = datetime(2026, 12, 14, 10, 30, tzinfo=UTC)


@pytest.mark.parametrize("control", ["\x85", "\u2028", "\u2029", "\x9b"])
def test_unicode_line_breaks_and_c1_controls_are_dropped(control):
    sealed = sealed_for("sam")
    title = f"Civics{control}BEGIN:VALARM{control}ACTION:AUDIO"
    hostile = sealed.model_copy(update={"pack": sealed.pack.model_copy(update={"title": title})})
    ics = build_review_ics(hostile, date(2026, 12, 14), NOW)
    assert control not in ics
    # splitlines() breaks on NEL and the Unicode separators, like some calendar readers do.
    assert not any(line.startswith(("BEGIN:VALARM", "ACTION:")) for line in ics.splitlines())
