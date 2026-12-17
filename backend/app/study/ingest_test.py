"""Hostile and ordinary PDFs through the notes reader."""

import time
import tracemalloc
import zlib

import pytest

from app.platform.apperr import AppError
from app.study import ingest
from app.study.ingest import pdf_text
from app.study.service import MAX_NOTES

SENTENCE = b"(Mitochondria release energy from glucose during cellular respiration.) Tj"


def _stream(content: bytes, entries: bytes = b"") -> bytes:
    packed = zlib.compress(content, 9)
    head = b"<< /Length %d /Filter /FlateDecode %s>>\nstream\n" % (len(packed), entries)
    return head + packed + b"\nendstream"


def one_page_pdf(page: bytes, form: bytes = b"BT ET") -> bytes:
    """A one-page PDF whose page content may draw the Form XObject /X1."""
    font = b"<< /Font << /F1 5 0 R >> >>"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> /XObject << /X1 6 0 R >> >> >>",
        _stream(page),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        _stream(form, b"/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources %s " % font),
    ]
    out, offsets = bytearray(b"%PDF-1.7\n"), []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objects) + 1,
        xref,
    )
    return bytes(out)


def text(operators: bytes) -> bytes:
    return b"BT /F1 12 Tf 72 700 Td " + operators + b" ET"


def test_text_on_the_page_and_inside_a_form_is_read():
    pdf = one_page_pdf(text(SENTENCE) + b"\n/X1 Do", form=text(b"(Glycolysis splits glucose.) Tj"))
    notes = pdf_text(pdf)
    assert "Mitochondria release energy" in notes
    assert "Glycolysis splits glucose" in notes


def test_compressed_bomb_is_refused_without_inflating_it():
    pdf = one_page_pdf(text(SENTENCE) + b" " * 30_000_000)
    assert len(pdf) < 40_000
    tracemalloc.start()
    try:
        with pytest.raises(AppError) as error:
            pdf_text(pdf)
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert error.value.code == "pdf_too_complex"
    assert peak < 12_000_000


def test_one_form_drawn_many_times_stops_at_the_notes_limit():
    pdf = one_page_pdf(b"/X1 Do\n" * 400, form=text(b"(" + b"A" * 5000 + b") Tj"))
    assert len(pdf) < 1000
    notes = pdf_text(pdf)
    assert MAX_NOTES <= len(notes) < MAX_NOTES + 5100


def test_forms_drawn_many_times_stop_at_the_time_budget(monkeypatch):
    monkeypatch.setattr(ingest, "MAX_PDF_SECONDS", 0.2)
    # A 100 KB drawing parsed 5000 times and no text to collect: minutes of work if unbounded.
    drawing = b"0 0 m 10 10 l S\n" * 6_000 + b"BT () Tj ET"
    pdf = one_page_pdf(b"/X1 Do\n" * 5_000, form=drawing)
    started = time.thread_time()
    with pytest.raises(AppError) as error:
        pdf_text(pdf)
    assert error.value.code == "pdf_too_complex"
    assert time.thread_time() - started < 5
