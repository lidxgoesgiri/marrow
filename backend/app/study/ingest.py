"""Read study notes from an uploaded text file or a text-based PDF."""

import time
from io import BytesIO
from typing import Any

from pypdf import PdfReader, apply_configuration
from pypdf.errors import LimitReachedError

from app.platform.apperr import AppError
from app.study.service import MAX_NOTES

MAX_PDF_PAGES = 30
MIN_PDF_TEXT = 40
MAX_CONTENT_BYTES = 2_000_000
# pypdf redoes work for every drawing of a form and every font a form lists, so a few kilobytes
# of PDF can cost minutes; reading stops after this much CPU time.
MAX_PDF_SECONDS = 3.0
# pypdf inflates a stream up to 75 MB by default; no stream may exceed the whole budget here.
_STREAM_LIMITS = {
    "zlib_maximum_output_length": MAX_CONTENT_BYTES,
    "lzw_maximum_output_length": MAX_CONTENT_BYTES,
    "run_length_maximum_output_length": MAX_CONTENT_BYTES,
    "brotli_maximum_output_length": MAX_CONTENT_BYTES,
    "array_based_stream_maximum_output_length": MAX_CONTENT_BYTES,
}


class _Stop(BaseException):  # not Exception: pypdf catches Exception around every form it draws
    """Enough text was read, or the content or time budget is spent."""


def pdf_text(data: bytes) -> str:
    try:
        with apply_configuration(**_STREAM_LIMITS):
            text = _read(PdfReader(BytesIO(data)))
    except AppError:
        raise
    except Exception as exc:  # pypdf raises many error types on broken or hostile files
        raise AppError(
            422, "unreadable_pdf", "This PDF could not be read. Paste your notes as text instead."
        ) from exc
    if len(text.strip()) < MIN_PDF_TEXT:
        raise AppError(
            422,
            "scanned_pdf",
            "This PDF looks scanned as images. Paste your notes as text instead, or pick a sample lesson.",
        )
    return text


def _read(reader: PdfReader) -> str:
    # Many PDFs are locked only against editing and open with an empty password.
    if reader.is_encrypted and not reader.decrypt(""):
        raise AppError(
            422,
            "encrypted_pdf",
            "This PDF is password-protected. Paste your notes as text instead.",
        )
    deadline = time.thread_time() + MAX_PDF_SECONDS
    parts: list[str] = []
    pieces: list[str] = []  # text of the current page, kept when reading stops midway
    chars = 0

    def on_operator(*_: Any) -> None:
        if time.thread_time() > deadline:
            raise _Stop

    def on_text(text: str, *_: Any) -> None:
        nonlocal chars
        pieces.append(text)
        chars += len(text)
        if chars >= MAX_NOTES:  # later text would be cut anyway
            raise _Stop

    content_bytes = 0
    for page in reader.pages[:MAX_PDF_PAGES]:
        pieces.clear()
        try:
            contents = page.get_contents()
            content_bytes += len(contents.get_data()) if contents is not None else 0
            # Megabytes of drawing operators are not study notes, and parsing them takes minutes.
            if content_bytes > MAX_CONTENT_BYTES:
                raise _Stop
            text = page.extract_text(visitor_operand_before=on_operator, visitor_text=on_text)
            parts.append(text or "")
        except (_Stop, LimitReachedError) as stop:
            parts.append("".join(pieces))
            if not any(parts):
                raise AppError(
                    422,
                    "pdf_too_complex",
                    "This PDF is too heavy to read here. Paste the key pages as text instead.",
                ) from stop
            break
    return "\n".join(parts)


def notes_from_upload(data: bytes) -> str:
    if data.startswith(b"%PDF-"):
        return pdf_text(data)
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise AppError(
            415, "unsupported_media_type", "Upload a PDF or a .txt file, or paste your notes."
        ) from exc
    if "\x00" in text:
        raise AppError(
            415, "unsupported_media_type", "Upload a PDF or a .txt file, or paste your notes."
        )
    return text
