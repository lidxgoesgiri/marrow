"""Read study notes from an uploaded text file or a text-based PDF."""

from io import BytesIO

from pypdf import PdfReader

from app.platform.apperr import AppError
from app.study.service import MAX_NOTES

MAX_PDF_PAGES = 30
MIN_PDF_TEXT = 40


def pdf_text(data: bytes) -> str:
    try:
        reader = PdfReader(BytesIO(data))
        if reader.is_encrypted:
            raise AppError(
                422,
                "encrypted_pdf",
                "This PDF is password-protected. Paste your notes as text instead.",
            )
        parts: list[str] = []
        for page in reader.pages[:MAX_PDF_PAGES]:
            parts.append(page.extract_text() or "")
            if sum(map(len, parts)) >= MAX_NOTES:  # later pages would be cut anyway
                break
        text = "\n".join(parts)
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
