"""RFC 5545 calendar file with day-3 and day-7 spaced recall reminders."""

import re
from datetime import date, datetime, timedelta

from app.audit.envelope import SealedAudit
from app.repair.service import REVIEW_DAYS

_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def _text(value: str) -> str:
    # Drop control characters first: a bare CR could start a new calendar property.
    clean = _CONTROL.sub("", value)
    return clean.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _fold(line: str) -> str:
    """Split lines longer than 75 octets; continuation lines start with one space."""
    pieces, current, size = [], "", 0
    for char in line:
        width = len(char.encode("utf-8"))
        if size + width > 75:
            pieces.append(current)
            current, size = " ", 1
        current += char
        size += width
    pieces.append(current)
    return "\r\n".join(pieces)


def build_review_ics(sealed: SealedAudit, base_date: date, now: datetime) -> str:
    pack, report = sealed.pack, sealed.report
    weak = [item for item in report.concept_results if item.status != "mastered"]
    if weak:
        steps = []
        for item in weak:
            concept = pack.concept(item.concept_id)
            steps.append(f"- {item.label}: {concept.micro_check.prompt if concept else item.label}")
    else:
        steps = ["- Recall the whole lesson from memory."]
    description = "Recall from memory first, then check your notes.\n" + "\n".join(steps)

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Marrow//Spaced Review//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
    ]
    for days in REVIEW_DAYS:
        day = base_date + timedelta(days=days)
        lines += [
            "BEGIN:VEVENT",
            f"UID:marrow-{report.audit_id}-day{days}",
            f"DTSTAMP:{now:%Y%m%dT%H%M%SZ}",
            f"DTSTART;VALUE=DATE:{day:%Y%m%d}",
            f"DTEND;VALUE=DATE:{day + timedelta(days=1):%Y%m%d}",
            f"SUMMARY:{_text(f'Marrow review (day {days}): {pack.title}')}",
            f"DESCRIPTION:{_text(description)}",
            "TRANSP:TRANSPARENT",
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return "".join(_fold(line) + "\r\n" for line in lines)
